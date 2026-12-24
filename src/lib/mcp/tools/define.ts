import { isServerErrorCode } from "@helm/core/errors";
import { MESSAGES } from "@helm/core/messages";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import {
	type CallToolResult,
	CLIENT_CAPABILITIES_META_KEY,
	type ClientCapabilities,
	type InputRequiredResult,
	isInputRequiredResult,
	type McpServer,
	type ServerContext,
	type ToolAnnotations,
} from "@modelcontextprotocol/server";
import type {
	FunctionArgs,
	FunctionReference,
	FunctionReturnType,
} from "convex/server";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { MCP_SCOPES, type McpAccess } from "../auth";
import { reportMcpFault } from "../report";
import { type ViewName, viewUri } from "../views/types";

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
	/** The JSON-RPC method this request runs, when the body named one. */
	method?: string;
	/**
	 * Whether the client shows MCP Apps views: `false` when a 2026-07-28
	 * request declares capabilities without the UI extension, `undefined`
	 * when the request does not say (the stateless 2025 transport).
	 */
	viewHost?: boolean;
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
	/** Hosts with MCP Apps render this view with the result. */
	view?: ViewName;
	/**
	 * `app`: only views may call it; hosts hide it from the model (MCP Apps
	 * `ui.visibility`). Default: the model and views alike.
	 */
	visibility?: "app";
	/**
	 * The text half of the result, for hosts without views and for the
	 * model. The structured result is unchanged.
	 */
	summary?: (value: never) => string;
	run: (
		args: z.infer<z.ZodObject<Input>>,
		context: ToolContext,
		request: ServerContext | undefined,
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
		// An app-only tool is the view's button. A client that says it shows
		// no views would hand it to the model, so it is not listed there.
		if (tool.visibility === "app" && context.viewHost === false) continue;
		const config = {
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
		};
		const callback = async (
			args: unknown,
			request?: ServerContext,
		): Promise<CallToolResult | InputRequiredResult> => {
			try {
				const value = await tool.run(args as never, context, request);
				if (isInputRequiredResult(value)) return value;
				// The SDK passes `resultType: "task"` on; its types do not know it.
				if (isTaskResult(value)) return value as never;
				return toolResult(value, tool.summary?.(value as never));
			} catch (error) {
				return toolError(error, tool.name);
			}
		};
		if (tool.view || tool.visibility) {
			registerAppTool(
				server,
				tool.name,
				{
					...config,
					_meta: {
						ui: {
							...(tool.view ? { resourceUri: viewUri(tool.view) } : {}),
							...(tool.visibility ? { visibility: [tool.visibility] } : {}),
						},
					},
				},
				callback as never,
			);
		} else {
			server.registerTool(tool.name, config, callback);
		}
	}
}

/**
 * What the client says it can do, on protocol revision 2026-07-28, where every
 * request carries it. The stateless 2025 fallback has no capabilities.
 */
export function clientCapabilities(
	request: ServerContext | undefined,
): ClientCapabilities | undefined {
	const envelope = request?.mcpReq.envelope as
		| Record<string, ClientCapabilities | undefined>
		| undefined;
	return envelope?.[CLIENT_CAPABILITIES_META_KEY];
}

/** Form elicitation: an empty `elicitation` object means form mode. */
export function supportsFormElicitation(request: ServerContext | undefined) {
	const elicitation = clientCapabilities(request)?.elicitation;
	if (!elicitation) return false;
	return elicitation.form !== undefined || elicitation.url === undefined;
}

export function toolResult(value: unknown, summary?: string): CallToolResult {
	const structured =
		value && typeof value === "object" && !Array.isArray(value)
			? (value as Record<string, unknown>)
			: { result: value };
	return {
		content: [
			{ type: "text" as const, text: summary ?? JSON.stringify(structured) },
		],
		structuredContent: structured,
	};
}

/**
 * A failed tool as the agent sees it. A ConvexError with a known code is Helm
 * refusing on purpose: the agent reads its English text and the code. A
 * malformed id is one of those refusals: the Convex functions take ids as
 * text and refuse them themselves, because production hides argument
 * validation errors (APP-1778). Anything else is a fault, such as Convex
 * being down (APP-2159): it goes to Sentry once, and the agent gets a tool
 * error it can read, never an HTTP 500 for the whole request.
 */
export function toolError(error: unknown, tool?: string): CallToolResult {
	if (error instanceof ConvexError) {
		const data = error.data as { code?: unknown } | undefined;
		const code = data && typeof data === "object" ? data.code : undefined;
		if (isServerErrorCode(code))
			return errorResult(`${MESSAGES.en.serverErrors[code]} (${code})`, code);
		return errorResult("Helm refused this.");
	}
	reportMcpFault(error, "tool", tool);
	return errorResult("The Helm tool failed.");
}

/** `code` lets a view tell Helm's refusals apart without reading words. */
function errorResult(message: string, code?: string): CallToolResult {
	return {
		isError: true,
		content: [{ type: "text" as const, text: message }],
		...(code ? { structuredContent: { error: { code } } } : {}),
	};
}

/** An MCP Tasks answer (`../tasks.ts`), which is no tool result to wrap. */
function isTaskResult(value: unknown): boolean {
	return (
		typeof value === "object" &&
		value !== null &&
		(value as { resultType?: unknown }).resultType === "task"
	);
}

/** A missing item, someone else's, or an id that is no item id at all. */
export function isNotFound(error: unknown): boolean {
	return (
		error instanceof ConvexError &&
		(error.data as { code?: unknown } | undefined)?.code === "notFound"
	);
}

/** Milliseconds since the epoch as ISO 8601, for agents. */
export function isoDate(ms: number | undefined): string | undefined {
	return typeof ms === "number" ? new Date(ms).toISOString() : undefined;
}

/** Times leave as ISO 8601: every `at`, `…At` and `waitingSince` number. */
export function agentShape(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(agentShape);
	if (!value || typeof value !== "object") return value;
	const out: Record<string, unknown> = {};
	for (const [key, field] of Object.entries(value)) {
		out[key] =
			typeof field === "number" &&
			(/^at$|At$/.test(key) || key === "waitingSince")
				? new Date(field).toISOString()
				: agentShape(field);
	}
	return out;
}
