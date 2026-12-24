import { getFunctionName } from "convex/server";
import { expect } from "vitest";
import type { McpAccess } from "../src/lib/mcp/auth";
import {
	type HelmMcpOptions,
	handleHelmMcpRequest,
} from "../src/lib/mcp/handler";
import type { HelmBackend } from "../src/lib/mcp/tools/define";

/** Shared fakes for the MCP endpoint tests (`src/lib/mcp/*.test.ts`). */
export const ORIGIN = "https://helm.example";
export const READ_WRITE = ["helm:read", "helm:write"];
export const READ = ["helm:read"];

export type Call = {
	kind: "query" | "mutation" | "action";
	name: string;
	args: unknown;
};

export const ITEM = {
	id: "item_1",
	origin: { type: "mcp", clientId: "client_t3", agent: "T3" },
	section: "choice",
	kind: "choice",
	title: "Pick a name",
	options: [{ label: "Helm" }, { label: "Rudder" }],
	links: [],
	refs: [],
	blocksWork: false,
	dedupeKey: "choice:name",
	status: "open",
	waitingSince: Date.parse("2026-11-30T10:00:00Z"),
	createdAt: Date.parse("2026-11-30T10:00:00Z"),
	updatedAt: Date.parse("2026-11-30T10:00:00Z"),
};

export const ANSWER = {
	id: "answer_1",
	itemId: "item_1",
	choice: "Helm",
	choiceIndex: 0,
	via: "app",
	at: Date.parse("2026-11-30T11:00:00Z"),
	superseded: false,
};

export const NOTE = {
	id: "note_1",
	itemId: "item_1",
	text: "Waarom niet Rudder?",
	at: Date.parse("2026-11-30T10:30:00Z"),
	waiting: true,
};

export function fakeBackend(
	responses: Record<string, (args: unknown) => unknown> = {},
): HelmBackend & { calls: Call[] } {
	const calls: Call[] = [];
	const all: Record<string, (args: unknown) => unknown> = {
		"profiles:viewer": () => ({
			status: "allowed",
			profile: { name: "Eric", locale: "en", timezone: "Europe/Amsterdam" },
		}),
		"items:listOpen": () => [ITEM],
		"items:get": () => ({
			item: ITEM,
			answer: null,
			deliveries: [],
			notes: [NOTE],
		}),
		"items:post": () => ({ item: ITEM, created: true }),
		"items:update": () => ITEM,
		"items:resolve": () => ({ ...ITEM, status: "resolved" }),
		"answers:list": () => [{ answer: ANSWER, item: ITEM }],
		"answers:markFetched": () => null,
		"answers:ack": () => ({ ...ANSWER, ack: { outcome: "done", at: 1 } }),
		"notes:list": () => [{ note: NOTE, item: ITEM }],
		"notes:markFetched": () => null,
		"notes:ack": () => ({ ...NOTE, waiting: false, ack: { at: 1 } }),
		...responses,
	};
	const run =
		(kind: Call["kind"]) => async (reference: never, args: unknown) => {
			const name = getFunctionName(reference);
			calls.push({ kind, name, args });
			const respond = all[name];
			if (!respond) throw new Error(`unexpected call ${name}`);
			return respond(args);
		};
	return {
		calls,
		query: run("query") as HelmBackend["query"],
		mutation: run("mutation") as HelmBackend["mutation"],
		action: run("action") as HelmBackend["action"],
	};
}

export function options(
	backend: HelmBackend,
	scopes: string[] = READ_WRITE,
): HelmMcpOptions {
	return {
		issuer: "https://clerk.example",
		verifyToken: async (token, resource): Promise<McpAccess | undefined> =>
			token === "good" && resource === `${ORIGIN}/mcp`
				? {
						userId: "user_eric",
						clientId: "client_t3",
						scopes: new Set(scopes),
						token,
					}
				: undefined,
		createBackend: () => backend,
		fetchUserInfo: async () => ({ name: "Eric", email: "eric@example.com" }),
		now: () => new Date("2026-11-30T12:00:00Z"),
	};
}

export function rpc(
	method: string,
	params?: unknown,
	init: { token?: string | null; origin?: string; httpMethod?: string } = {},
) {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
	});
	const token = init.token === undefined ? "good" : init.token;
	if (token) headers.set("authorization", `Bearer ${token}`);
	if (init.origin) headers.set("origin", init.origin);
	const httpMethod = init.httpMethod ?? "POST";
	return new Request(`${ORIGIN}/mcp`, {
		method: httpMethod,
		headers,
		body:
			httpMethod === "POST"
				? JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
				: undefined,
	});
}

export async function result<T>(response: Response) {
	expect(response.status).toBe(200);
	return ((await response.json()) as { result: T }).result;
}

export type ToolResult = {
	isError?: boolean;
	content: { text: string }[];
	structuredContent?: Record<string, unknown>;
};

export async function callTool(
	backend: HelmBackend,
	name: string,
	args: Record<string, unknown>,
	scopes?: string[],
) {
	return result<ToolResult>(
		await handleHelmMcpRequest(
			rpc("tools/call", { name, arguments: args }),
			options(backend, scopes),
		),
	);
}

export async function toolNames(scopes: string[]) {
	const listed = await result<{ tools: { name: string }[] }>(
		await handleHelmMcpRequest(
			rpc("tools/list"),
			options(fakeBackend(), scopes),
		),
	);
	return listed.tools.map((t) => t.name).sort();
}

/** Protocol revision 2026-07-28: no initialize; every request carries its envelope. */
export const REVISION = "2026-07-28";

export function modern(
	method: string,
	params: Record<string, unknown> = {},
	capabilities: Record<string, unknown> = {},
) {
	const headers = new Headers({
		accept: "application/json, text/event-stream",
		"content-type": "application/json",
		authorization: "Bearer good",
		"mcp-protocol-version": REVISION,
		"mcp-method": method,
	});
	const name = params.name ?? params.uri ?? params.taskId;
	if (typeof name === "string") headers.set("mcp-name", name);
	return new Request(`${ORIGIN}/mcp`, {
		method: "POST",
		headers,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method,
			params: {
				...params,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": REVISION,
					"io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
					"io.modelcontextprotocol/clientCapabilities": capabilities,
				},
			},
		}),
	});
}

export type Rpc<T> = { result?: T; error?: { code: number; message: string } };

/** Sends a request and returns its JSON-RPC reply (a result or an error). */
export async function send<T>(
	request: Request,
	backend: HelmBackend = fakeBackend(),
	scopes: string[] = READ_WRITE,
): Promise<Rpc<T>> {
	const response = await handleHelmMcpRequest(
		request,
		options(backend, scopes),
	);
	expect(response.status).toBe(200);
	return (await response.json()) as Rpc<T>;
}
