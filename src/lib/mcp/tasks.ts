import {
	type McpServer,
	MissingRequiredClientCapabilityError,
	ProtocolError,
	ProtocolErrorCode,
	type ServerContext,
} from "@modelcontextprotocol/server";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../../convex/_generated/api";
import {
	agentShape,
	canWrite,
	clientCapabilities,
	isNotFound,
	isoDate,
	type ToolContext,
	toolResult,
} from "./tools/define";

/**
 * The MCP Tasks extension (revision 2026-07-28): a client that declares it
 * gets a task for a blocking question and polls `tasks/get` for the answer.
 *
 * A task is not stored: it is a view of its item, and the task id is the item
 * id. The item already has the owner, the state, the times and the answer, so
 * a task can never disagree with the inbox. The SDK has no task support of its
 * own, only a seam for these handlers.
 */
const TASKS_EXTENSION = "io.modelcontextprotocol/tasks";

/** People answer in minutes to days, and 30 s is the slowest Claude polls. */
const POLL_INTERVAL_MS = 30_000;

type Item = Pick<
	FunctionReturnType<typeof api.items.get>["item"],
	"id" | "title" | "status" | "createdAt" | "updatedAt"
> & { outcome?: { type: string; note?: string } };

export function supportsTasks(request: ServerContext | undefined): boolean {
	return (
		clientCapabilities(request)?.extensions?.[TASKS_EXTENSION] !== undefined
	);
}

const STATUS = {
	open: "working",
	answered: "completed",
	resolved: "cancelled",
	withdrawn: "cancelled",
} as const;

function statusMessage(item: Item): string {
	if (item.status === "open")
		return `Waiting for the user to answer "${item.title}" in Helm (item ${item.id}).`;
	if (item.status === "answered")
		return `The user answered "${item.title}" in Helm (item ${item.id}).`;
	const why = [item.outcome?.type, item.outcome?.note]
		.filter(Boolean)
		.join(": ");
	return `"${item.title}" was closed in Helm without an answer (item ${item.id})${why ? `: ${why}` : "."}`;
}

function taskOf(item: Item) {
	return {
		taskId: item.id,
		status: STATUS[item.status],
		statusMessage: statusMessage(item),
		createdAt: isoDate(item.createdAt),
		lastUpdatedAt: isoDate(item.updatedAt),
		// Items are kept, so a question may stay open for as long as it takes.
		ttlMs: null,
		pollIntervalMs: POLL_INTERVAL_MS,
	};
}

/** The `tools/call` result that hands the client a task for this item. */
export function taskResult(item: Item) {
	return { resultType: "task" as const, ...taskOf(item) };
}

const params = z.object({ taskId: z.string().min(1) });

/**
 * Runs a `tasks/*` request for a client that declared the extension. A missing
 * item and someone else's read the same; a fault is logged, not shown.
 */
async function answer<T>(
	request: ServerContext,
	run: () => Promise<T>,
): Promise<T> {
	if (!supportsTasks(request))
		throw new MissingRequiredClientCapabilityError({
			requiredCapabilities: { extensions: { [TASKS_EXTENSION]: {} } },
		});
	try {
		return await run();
	} catch (error) {
		if (error instanceof ProtocolError) throw error;
		if (isNotFound(error))
			throw new ProtocolError(
				ProtocolErrorCode.InvalidParams,
				"Task not found",
			);
		console.error("Helm MCP task request failed", error);
		throw new ProtocolError(
			ProtocolErrorCode.InternalError,
			"The Helm task request failed.",
		);
	}
}

function isClosed(error: unknown): boolean {
	return (
		error instanceof ConvexError &&
		(error.data as { code?: unknown } | undefined)?.code === "itemClosed"
	);
}

export function registerTasks(server: McpServer, context: ToolContext) {
	const { backend, access } = context;
	const read = (taskId: string) =>
		backend.query(api.items.get, { itemId: taskId });

	server.server.registerCapabilities({ extensions: { [TASKS_EXTENSION]: {} } });

	server.server.setRequestHandler(
		"tasks/get",
		{ params },
		async ({ taskId }, request) =>
			answer(request, async () => {
				const { item, answer: given } = await read(taskId);
				if (item.status !== "answered" || !given) return taskOf(item);
				if (canWrite(access))
					await backend
						.mutation(api.answers.markFetched, { answerIds: [given.id] })
						.catch((error: unknown) =>
							console.error("markFetched failed", error),
						);
				return {
					...taskOf(item),
					result: toolResult(
						agentShape({
							item: { id: item.id, title: item.title },
							answer: given,
						}),
					),
				};
			}),
	);

	// Helm never asks the client for input through a task, so there is nothing
	// to update: the spec's empty acknowledgement, for the user's own task.
	server.server.setRequestHandler(
		"tasks/update",
		{ params: params.loose() },
		async ({ taskId }, request) =>
			answer(request, async () => {
				await read(taskId);
				return {};
			}),
	);

	// The question was only there for this task, so it leaves the inbox.
	server.server.setRequestHandler(
		"tasks/cancel",
		{ params },
		async ({ taskId }, request) =>
			answer(request, async () => {
				if (!canWrite(access))
					throw new ProtocolError(
						ProtocolErrorCode.InvalidRequest,
						"Cancelling a task needs the helm:write scope.",
					);
				await backend
					.mutation(api.items.resolve, {
						itemId: taskId,
						outcome: "withdrawn",
						note: "The agent cancelled its task.",
					})
					.catch((error: unknown) => {
						// Answered or closed just before: the cancel came too late.
						if (!isClosed(error)) throw error;
					});
				return {};
			}),
	);
}
