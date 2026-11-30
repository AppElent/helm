import { isServerErrorCode } from "@helm/core/errors";
import { MESSAGES } from "@helm/core/messages";
import type {
	CallToolResult,
	McpServer,
	ToolAnnotations,
} from "@modelcontextprotocol/server";
import type {
	FunctionArgs,
	FunctionReference,
	FunctionReturnType,
} from "convex/server";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { MCP_SCOPES, type McpAccess } from "../auth";

/** The Convex calls tools make, as the signed-in user. ConvexHttpClient fits. */
export type HelmBackend = {
	query<Query extends FunctionReference<"query">>(
		query: Query,
		args: FunctionArgs<Query>,
	): Promise<FunctionReturnType<Query>>;
	mutation<Mutation extends FunctionReference<"mutation">>(
		mutation: Mutation,
		args: FunctionArgs<Mutation>,
	): Promise<FunctionReturnType<Mutation>>;
	action<Action extends FunctionReference<"action">>(
		action: Action,
		args: FunctionArgs<Action>,
	): Promise<FunctionReturnType<Action>>;
};

export type ToolContext = {
	backend: HelmBackend;
	access: McpAccess;
	/** This endpoint's URL as the client sees it (the OAuth resource). */
	endpointUrl: string;
	/** Fetches the OAuth userinfo document for the caller's token. */
	userInfo: () => Promise<Record<string, unknown> | undefined>;
	now: () => Date;
};

type Shape = Record<string, z.ZodType>;

type ToolDefinition<Input extends Shape> = {
	name: string;
	title: string;
	description: string;
	input: Input;
	/** Read tools need helm:read; write tools need helm:write. */
	access: "read" | "write";
	annotations?: Omit<ToolAnnotations, "title" | "readOnlyHint">;
	run: (
		args: z.infer<z.ZodObject<Input>>,
		context: ToolContext,
	) => Promise<unknown>;
};

export type AnyToolDefinition = ToolDefinition<Shape>;

export function defineTool<Input extends Shape>(
	definition: ToolDefinition<Input>,
): AnyToolDefinition {
	return definition as unknown as AnyToolDefinition;
}

export function canWrite(access: Pick<McpAccess, "scopes">): boolean {
	return access.scopes.has(MCP_SCOPES.write);
}

/**
 * Registers only the tools the token's scopes allow. A write grant implies
 * read: a client that asked for `helm:write` alone still sees the read tools,
 * because Convex lets the same token read.
 */
export function registerTools(
	server: McpServer,
	tools: readonly AnyToolDefinition[],
	context: ToolContext,
) {
	const write = canWrite(context.access);
	const read = write || context.access.scopes.has(MCP_SCOPES.read);
	for (const tool of tools) {
		if (!(tool.access === "read" ? read : write)) continue;
		server.registerTool(
			tool.name,
			{
				title: tool.title,
				description: tool.description,
				inputSchema: z.object(tool.input),
				annotations: {
					title: tool.title,
					readOnlyHint: tool.access === "read",
					openWorldHint: false,
					...(tool.access === "write"
						? { destructiveHint: false, idempotentHint: false }
						: {}),
					...tool.annotations,
				},
			},
			async (args: unknown): Promise<CallToolResult> => {
				try {
					return toolResult(await tool.run(args as never, context));
				} catch (error) {
					return toolError(error);
				}
			},
		);
	}
}

export function toolResult(value: unknown): CallToolResult {
	const structured =
		value && typeof value === "object" && !Array.isArray(value)
			? (value as Record<string, unknown>)
			: { result: value };
	return {
		content: [{ type: "text" as const, text: JSON.stringify(structured) }],
		structuredContent: structured,
	};
}

/**
 * A failed tool as the agent sees it. A ConvexError with a known code is Helm
 * refusing on purpose: the agent reads its English text and the code. A
 * rejected argument (an id of the wrong kind) is the caller's mistake.
 * Anything else is a fault, logged, and the agent hears only that it failed.
 */
export function toolError(error: unknown): CallToolResult {
	if (error instanceof ConvexError) {
		const data = error.data as { code?: unknown } | undefined;
		const code = data && typeof data === "object" ? data.code : undefined;
		if (isServerErrorCode(code))
			return errorResult(`${MESSAGES.en.serverErrors[code]} (${code})`);
		return errorResult("Helm refused this.");
	}
	if (error instanceof Error && /ArgumentValidationError/.test(error.message))
		return errorResult(
			"An id or value was not valid. Use ids returned by Helm's tools.",
		);
	console.error("Helm MCP tool failed", error);
	return errorResult("The Helm tool failed.");
}

function errorResult(message: string): CallToolResult {
	return {
		isError: true,
		content: [{ type: "text" as const, text: message }],
	};
}

/** Milliseconds since the epoch as ISO 8601, for agents. */
export function isoDate(ms: number | undefined): string | undefined {
	return typeof ms === "number" ? new Date(ms).toISOString() : undefined;
}
