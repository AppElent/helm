// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
	agent,
	clearEnv,
	decision,
	ERIC,
	setup,
	setupEnv,
	type T,
} from "../../../test/helm";
import {
	callTool,
	fakeBackend,
	modern,
	options,
	READ,
	READ_WRITE,
	type Rpc,
	type ToolResult,
} from "../../../test/mcp";
import { handleHelmMcpRequest } from "./handler";
import type { HelmBackend } from "./tools/define";

const TASKS = { extensions: { "io.modelcontextprotocol/tasks": {} } };

type Task = {
	resultType: string;
	taskId: string;
	status: string;
	statusMessage: string;
	createdAt: string;
	lastUpdatedAt: string;
	ttlMs: number | null;
	pollIntervalMs: number;
	result?: ToolResult;
};

/** An MCP client on the real Convex functions, as a user's connected app. */
function client(t: T, subject = ERIC.subject, scopes = READ_WRITE) {
	const backend = t.withIdentity(
		agent(scopes.join(" "), subject),
	) as unknown as HelmBackend;
	return async <R = Task>(
		method: string,
		params: Record<string, unknown>,
		capabilities: Record<string, unknown> = TASKS,
	) => {
		const response = await handleHelmMcpRequest(
			modern(method, params, capabilities),
			options(backend, scopes),
		);
		return (await response.json()) as Rpc<R>;
	};
}

const post = (overrides: Record<string, unknown> = {}) => ({
	name: "post_item",
	arguments: decision({ blocksWork: true, ...overrides }),
});

async function postTask(t: T) {
	const { result } = await client(t)("tools/call", post());
	if (!result?.taskId) throw new Error("no task");
	return result;
}

async function answerAsEric(t: T, taskId: string) {
	const eric = t.withIdentity(ERIC);
	const itemId = taskId as Id<"items">;
	const { item } = await eric.query(api.items.get, { itemId });
	return await eric.mutation(api.items.answer, {
		itemId,
		itemVersion: item.updatedAt,
		choiceIndex: 1,
	});
}

beforeEach(setupEnv);
afterEach(() => {
	clearEnv();
	vi.restoreAllMocks();
});

describe("MCP Tasks (APP-1171)", () => {
	it("says it supports tasks", async () => {
		const { result } = await client(setup())<{
			capabilities: { extensions: Record<string, unknown> };
		}>("server/discover", {});
		expect(result?.capabilities.extensions).toMatchObject(TASKS.extensions);
		// The skills extension is still there beside it.
		expect(
			Object.keys(result?.capabilities.extensions ?? {}).length,
		).toBeGreaterThan(1);
	});

	it("answers a blocking question with a task that completes with the answer", async () => {
		const t = setup();
		const call = client(t);
		const task = await postTask(t);
		expect(task).toMatchObject({
			resultType: "task",
			status: "working",
			ttlMs: null,
			pollIntervalMs: 30_000,
		});
		expect(task.statusMessage).toContain(task.taskId);
		expect(new Date(task.createdAt).toISOString()).toBe(task.createdAt);

		const working = await call("tasks/get", { taskId: task.taskId });
		expect(working.result).toMatchObject({
			resultType: "complete",
			taskId: task.taskId,
			status: "working",
		});
		expect(working.result).not.toHaveProperty("result");

		await answerAsEric(t, task.taskId);
		const done = await call("tasks/get", { taskId: task.taskId });
		expect(done.result).toMatchObject({
			resultType: "complete",
			status: "completed",
		});
		const read = await call<ToolResult>("tools/call", {
			name: "get_item",
			arguments: { itemId: task.taskId },
		});
		const { fetchedAt, ...answer } = (read.result?.structuredContent?.answer ??
			{}) as Record<string, unknown>;
		expect(fetchedAt).toBeTruthy();
		expect(done.result?.result?.structuredContent).toEqual({
			item: { id: task.taskId, title: "Pick a name" },
			answer,
		});
		expect(answer).toMatchObject({ choice: "Rudder", choiceIndex: 1 });
		expect(JSON.parse(done.result?.result?.content[0]?.text ?? "")).toEqual(
			done.result?.result?.structuredContent,
		);
		// The other route still finds it: the answer waits to be acknowledged.
		const listed = await call<ToolResult>("tools/call", {
			name: "list_answers",
			arguments: { mine: true },
		});
		expect(listed.result?.structuredContent?.answers).toHaveLength(1);
	});

	it("gives a retried post the same task, with the status it now has", async () => {
		const t = setup();
		const task = await postTask(t);
		await answerAsEric(t, task.taskId);
		expect(await postTask(t)).toMatchObject({
			taskId: task.taskId,
			status: "completed",
		});
	});

	it.each([
		["the client has no tasks", {}, {}],
		["the question does not block", { blocksWork: false }, TASKS],
		[
			"there is nothing to answer",
			{ options: [], recommended: undefined },
			TASKS,
		],
		[
			"the agent asked for a callback",
			{ callback: { url: "https://hooks.example.com/wake" } },
			TASKS,
		],
	])("returns the item when %s", async (_, overrides, capabilities) => {
		const { result } = await client(setup())<ToolResult>(
			"tools/call",
			post(overrides),
			capabilities,
		);
		expect(result).toMatchObject({
			resultType: "complete",
			structuredContent: { created: true },
		});
	});

	it("changes nothing for a 2025 client", async () => {
		const out = await callTool(fakeBackend(), "post_item", post().arguments);
		expect(out.structuredContent).toMatchObject({ created: true });
	});

	it("reports a refused post as a tool error, not a task", async () => {
		const t = setup();
		await postTask(t);
		const { result } = await client(t)<ToolResult>(
			"tools/call",
			post({ title: "Something else" }),
		);
		expect(result?.isError).toBe(true);
		expect(result?.content[0]?.text).toContain("(dedupeKeyConflict)");
	});

	it.each(["obsolete", "withdrawn", "answeredElsewhere"])(
		"is cancelled when the item closes as %s",
		async (outcome) => {
			const t = setup();
			const { taskId } = await postTask(t);
			await client(t)("tools/call", {
				name: "resolve_item",
				arguments: { itemId: taskId, outcome, note: "Not needed." },
			});
			const { result } = await client(t)("tasks/get", { taskId });
			expect(result?.status).toBe("cancelled");
			expect(result?.statusMessage).toContain(`${outcome}: Not needed.`);
		},
	);

	it("withdraws the question when the client cancels, and never an answer", async () => {
		const t = setup();
		const { taskId } = await postTask(t);
		const call = client(t);
		expect((await call("tasks/cancel", { taskId })).result).toMatchObject({
			resultType: "complete",
		});
		expect((await call("tasks/get", { taskId })).result?.status).toBe(
			"cancelled",
		);
		expect(await t.withIdentity(ERIC).query(api.items.listOpen, {})).toEqual(
			[],
		);

		const other = await call("tools/call", post({ dedupeKey: "second" }));
		const answered = other.result?.taskId ?? "";
		await answerAsEric(t, answered);
		expect((await call("tasks/cancel", { taskId: answered })).error).toBe(
			undefined,
		);
		expect((await call("tasks/get", { taskId: answered })).result?.status).toBe(
			"completed",
		);
	});

	it("acknowledges an update, which it never asks for", async () => {
		const t = setup();
		const { taskId } = await postTask(t);
		const { result } = await client(t)("tasks/update", {
			taskId,
			inputResponses: {},
		});
		expect(result).toMatchObject({ resultType: "complete" });
	});

	it.each(["tasks/get", "tasks/update", "tasks/cancel"])(
		"%s finds no task of another user, and none that does not exist",
		async (method) => {
			const t = setup();
			const { taskId } = await postTask(t);
			const anna = await client(t, "user_anna")(method, { taskId });
			expect(anna.error).toMatchObject({
				code: -32602,
				message: "Task not found",
			});
			expect((await client(t)("tasks/get", { taskId })).result?.status).toBe(
				"working",
			);
			await t.run((ctx) => ctx.db.delete(taskId as Id<"items">));
			const gone = await client(t)(method, { taskId });
			expect(gone.error).toEqual(anna.error);
		},
	);

	it.each(["tasks/get", "tasks/update", "tasks/cancel"])(
		"%s refuses a client that did not declare tasks",
		async (method) => {
			const t = setup();
			const { taskId } = await postTask(t);
			const { error } = await client(t)(method, { taskId }, {});
			expect(error).toMatchObject({
				code: -32021,
				data: { requiredCapabilities: TASKS },
			});
		},
	);

	it("lets a read-only token follow a task but not cancel it", async () => {
		const t = setup();
		const { taskId } = await postTask(t);
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const reader = client(t, ERIC.subject, READ);
		expect((await reader("tasks/cancel", { taskId })).error).toMatchObject({
			code: -32600,
			message: expect.stringContaining("helm:write"),
		});
		expect(logged).not.toHaveBeenCalled();
		await answerAsEric(t, taskId);
		expect((await reader("tasks/get", { taskId })).result?.status).toBe(
			"completed",
		);
	});

	it.each(["tasks/get", "tasks/update", "tasks/cancel"])(
		"%s finds no task for something that is no item id",
		async (method) => {
			const { error } = await client(setup())(method, { taskId: "nope" });
			expect(error).toMatchObject({ code: -32602, message: "Task not found" });
		},
	);

	it("works again after the user reopens the item", async () => {
		const t = setup();
		const { taskId } = await postTask(t);
		await answerAsEric(t, taskId);
		await t
			.withIdentity(ERIC)
			.mutation(api.items.reopen, { itemId: taskId as Id<"items"> });
		expect((await client(t)("tasks/get", { taskId })).result?.status).toBe(
			"working",
		);
	});

	it("needs a new dedupeKey to ask again after a cancel", async () => {
		const t = setup();
		const { taskId } = await postTask(t);
		const call = client(t);
		await call("tasks/cancel", { taskId });
		expect(await postTask(t)).toMatchObject({ taskId, status: "cancelled" });
		const again = await call("tools/call", post({ dedupeKey: "again" }));
		expect(again.result?.status).toBe("working");
	});

	it("hides a fault", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const backend = fakeBackend({
			"items:get": () => {
				throw new Error("database password is hunter2");
			},
		});
		const response = await handleHelmMcpRequest(
			modern("tasks/get", { taskId: "item_1" }, TASKS),
			options(backend),
		);
		expect((await response.json()).error).toMatchObject({
			code: -32603,
			message: "The Helm task request failed.",
		});
	});
});
