// @vitest-environment node
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import type { McpAccess } from "./auth";
import {
	type HelmMcpOptions,
	handleHelmMcpRequest,
	MAX_REQUEST_BODY_BYTES,
} from "./handler";
import { HELM_MCP_TOOLS } from "./server";
import { skillCatalogFor } from "./skills";
import type { HelmBackend } from "./tools/define";
import { handleWellKnownRequest } from "./wellKnown";

const ORIGIN = "https://helm.example";
const READ_WRITE = ["helm:read", "helm:write"];
const READ = ["helm:read"];

type Call = {
	kind: "query" | "mutation" | "action";
	name: string;
	args: unknown;
};

const ITEM = {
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

const ANSWER = {
	id: "answer_1",
	itemId: "item_1",
	choice: "Helm",
	choiceIndex: 0,
	via: "app",
	at: Date.parse("2026-11-30T11:00:00Z"),
	superseded: false,
};

function fakeBackend(
	responses: Record<string, (args: unknown) => unknown> = {},
): HelmBackend & { calls: Call[] } {
	const calls: Call[] = [];
	const all: Record<string, (args: unknown) => unknown> = {
		"profiles:viewer": () => ({
			status: "allowed",
			profile: { name: "Eric", locale: "en", timezone: "Europe/Amsterdam" },
		}),
		"items:listOpen": () => [ITEM],
		"items:get": () => ({ item: ITEM, answer: null, deliveries: [] }),
		"items:post": () => ({ item: ITEM, created: true }),
		"items:update": () => ITEM,
		"items:resolve": () => ({ ...ITEM, status: "resolved" }),
		"answers:list": () => [{ answer: ANSWER, item: ITEM }],
		"answers:markFetched": () => null,
		"answers:ack": () => ({ ...ANSWER, ack: { outcome: "done", at: 1 } }),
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

function options(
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

function rpc(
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

async function result<T>(response: Response) {
	expect(response.status).toBe(200);
	return ((await response.json()) as { result: T }).result;
}

type ToolResult = {
	isError?: boolean;
	content: { text: string }[];
	structuredContent?: Record<string, unknown>;
};

async function callTool(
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

async function toolNames(scopes: string[]) {
	const listed = await result<{ tools: { name: string }[] }>(
		await handleHelmMcpRequest(
			rpc("tools/list"),
			options(fakeBackend(), scopes),
		),
	);
	return listed.tools.map((t) => t.name).sort();
}

describe("Helm MCP endpoint", () => {
	it("challenges an unauthenticated request with resource metadata", async () => {
		const response = await handleHelmMcpRequest(
			rpc("tools/list", undefined, { token: null }),
			options(fakeBackend()),
		);
		expect(response.status).toBe(401);
		expect(response.headers.get("www-authenticate")).toContain(
			`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
		);
	});

	it("refuses an invalid token and a token without a Helm scope", async () => {
		const bad = await handleHelmMcpRequest(
			rpc("tools/list", undefined, { token: "bad" }),
			options(fakeBackend()),
		);
		expect(bad.status).toBe(401);
		expect(bad.headers.get("www-authenticate")).toContain(
			'error="invalid_token"',
		);
		const none = await handleHelmMcpRequest(
			rpc("tools/list"),
			options(fakeBackend(), ["openid"]),
		);
		expect(none.status).toBe(403);
		expect(none.headers.get("www-authenticate")).toContain(
			'error="insufficient_scope"',
		);
	});

	it("allows only listed browser origins, and only POST", async () => {
		const evil = await handleHelmMcpRequest(
			rpc("tools/list", undefined, { origin: "https://evil.example" }),
			options(fakeBackend()),
		);
		expect(evil.status).toBe(403);
		const claude = await handleHelmMcpRequest(
			rpc("tools/list", undefined, { origin: "https://claude.ai" }),
			options(fakeBackend()),
		);
		expect(claude.headers.get("access-control-allow-origin")).toBe(
			"https://claude.ai",
		);
		const get = await handleHelmMcpRequest(
			rpc("tools/list", undefined, { httpMethod: "GET" }),
			options(fakeBackend()),
		);
		expect(get.status).toBe(405);
	});

	it("refuses a body over the bound before it reaches a tool", async () => {
		const backend = fakeBackend();
		const response = await handleHelmMcpRequest(
			rpc("tools/call", {
				name: "post_item",
				arguments: { details: "x".repeat(MAX_REQUEST_BODY_BYTES) },
			}),
			options(backend),
		);
		expect(response.status).toBe(413);
		expect(backend.calls).toEqual([]);
	});

	it("initializes with Helm's name and instructions", async () => {
		const init = await result<{
			serverInfo: { name: string };
			instructions: string;
		}>(
			await handleHelmMcpRequest(
				rpc("initialize", {
					protocolVersion: "2025-06-18",
					capabilities: {},
					clientInfo: { name: "test", version: "1" },
				}),
				options(fakeBackend()),
			),
		);
		expect(init.serverInfo.name).toBe("helm");
		expect(init.instructions).toContain("post_item");
	});

	it("lists only read tools for a read-only token", async () => {
		expect(await toolNames(READ)).toEqual([
			"get_current_user",
			"get_item",
			"list_answers",
			"list_open_items",
		]);
	});

	it("lists every tool for a write token, and no tool answers an item", async () => {
		const names = await toolNames(READ_WRITE);
		expect(names).toEqual(HELM_MCP_TOOLS.map((t) => t.name).sort());
		expect(names).toEqual([
			"ack_answer",
			"get_current_user",
			"get_item",
			"list_answers",
			"list_open_items",
			"post_item",
			"resolve_item",
			"update_item",
		]);
		expect(await toolNames(["helm:write"])).toEqual(names);
	});

	it("returns the user's locale and granted scopes", async () => {
		const out = await callTool(fakeBackend(), "get_current_user", {});
		expect(out.structuredContent).toEqual({
			name: "Eric",
			email: "eric@example.com",
			hasHelmAccess: true,
			locale: "en",
			timeZone: "Europe/Amsterdam",
			scopes: ["helm:read", "helm:write"],
			serverTime: "2026-11-30T12:00:00.000Z",
		});
	});

	it("lists open items with ISO times", async () => {
		const backend = fakeBackend();
		const out = await callTool(backend, "list_open_items", {
			section: "choice",
		});
		expect(backend.calls[0]).toEqual({
			kind: "query",
			name: "items:listOpen",
			args: { section: "choice" },
		});
		expect(out.structuredContent).toMatchObject({
			items: [{ id: "item_1", waitingSince: "2026-11-30T10:00:00.000Z" }],
		});
	});

	it("posts an item through the Convex action, with its callback", async () => {
		const backend = fakeBackend();
		const out = await callTool(backend, "post_item", {
			dedupeKey: "choice:name",
			kind: "choice",
			title: "Pick a name",
			options: [{ label: "Helm" }, { label: "Rudder" }],
			callback: { url: "https://hooks.example.com/wake" },
		});
		expect(out.isError).toBeUndefined();
		expect(backend.calls[0]).toMatchObject({
			kind: "action",
			name: "items:post",
			args: {
				dedupeKey: "choice:name",
				callback: { url: "https://hooks.example.com/wake" },
			},
		});
		expect(out.structuredContent).toMatchObject({ created: true });
	});

	it("rejects a post without a dedupeKey before calling Convex", async () => {
		const backend = fakeBackend();
		const out = await callTool(backend, "post_item", {
			kind: "choice",
			title: "No key",
		});
		expect(out.isError).toBe(true);
		expect(backend.calls).toEqual([]);
	});

	it("passes update, resolve and ack through to Convex", async () => {
		const backend = fakeBackend();
		await callTool(backend, "update_item", {
			itemId: "item_1",
			refs: [
				{
					kind: "pr",
					provider: "github",
					externalId: "AppElent/helm#2",
					headSha: "cccccccccccccccccccccccccccccccccccccccc",
				},
			],
		});
		await callTool(backend, "resolve_item", {
			itemId: "item_1",
			outcome: "answeredElsewhere",
		});
		await callTool(backend, "ack_answer", {
			answerId: "answer_1",
			outcome: "done",
			result: "Merged",
		});
		expect(backend.calls.map((c) => [c.name, c.args])).toEqual([
			[
				"items:update",
				{
					itemId: "item_1",
					patch: {
						refs: [
							{
								kind: "pr",
								provider: "github",
								externalId: "AppElent/helm#2",
								headSha: "cccccccccccccccccccccccccccccccccccccccc",
							},
						],
					},
				},
			],
			["items:resolve", { itemId: "item_1", outcome: "answeredElsewhere" }],
			[
				"answers:ack",
				{ answerId: "answer_1", outcome: "done", result: "Merged" },
			],
		]);
	});

	it("marks listed answers fetched with a write grant, not with read only", async () => {
		const writer = fakeBackend();
		const out = await callTool(writer, "list_answers", {
			mine: true,
			since: "2026-11-30T00:00:00Z",
		});
		expect(writer.calls.map((c) => c.name)).toEqual([
			"answers:list",
			"answers:markFetched",
		]);
		expect(writer.calls[0]?.args).toEqual({
			mine: true,
			since: Date.parse("2026-11-30T00:00:00Z"),
		});
		expect(writer.calls[1]?.args).toEqual({ answerIds: ["answer_1"] });
		expect(out.structuredContent).toMatchObject({
			answers: [{ answer: { at: "2026-11-30T11:00:00.000Z" } }],
		});
		const reader = fakeBackend();
		await callTool(reader, "list_answers", {}, READ);
		expect(reader.calls.map((c) => c.name)).toEqual(["answers:list"]);
	});

	it("refuses a write tool for a read-only token", async () => {
		const backend = fakeBackend();
		const response = await handleHelmMcpRequest(
			rpc("tools/call", {
				name: "post_item",
				arguments: { dedupeKey: "k", kind: "choice", title: "t" },
			}),
			options(backend, READ),
		);
		const body = (await response.json()) as {
			result?: { isError?: boolean };
			error?: unknown;
		};
		expect(body.error ?? body.result?.isError).toBeTruthy();
		expect(backend.calls).toEqual([]);
	});

	it("shows Helm's refusals by code, and hides faults", async () => {
		const refused = await callTool(
			fakeBackend({
				"items:post": () => {
					throw new ConvexError({ code: "dedupeKeyConflict" });
				},
			}),
			"post_item",
			{ dedupeKey: "k", kind: "choice", title: "t" },
		);
		expect(refused).toMatchObject({ isError: true });
		expect(refused.content[0]?.text).toContain("(dedupeKeyConflict)");
		const broken = await callTool(
			fakeBackend({
				"items:get": () => {
					throw new Error("database password is hunter2");
				},
			}),
			"get_item",
			{ itemId: "item_1" },
		);
		expect(broken.content[0]?.text).toBe("The Helm tool failed.");
	});
});

describe("skills", () => {
	it("lists write skills only with a write grant", async () => {
		const read = await skillCatalogFor({ scopes: new Set(READ) });
		const write = await skillCatalogFor({ scopes: new Set(READ_WRITE) });
		expect(read.entries.map((s) => s.frontmatter.name).sort()).toEqual([
			"process-answers",
		]);
		expect(write.entries.map((s) => s.frontmatter.name).sort()).toEqual([
			"post-a-decision",
			"process-answers",
		]);
	});

	it("names only tools the server has", async () => {
		const write = await skillCatalogFor({ scopes: new Set(READ_WRITE) });
		const tools = new Set(HELM_MCP_TOOLS.map((t) => t.name));
		for (const skill of write.entries) {
			const text = JSON.stringify(skill);
			for (const [, name] of text.matchAll(/`([a-z]+_[a-z_]+)`/g))
				expect(tools, `${skill.frontmatter.name} names ${name}`).toContain(
					name,
				);
		}
	});
});

describe("OAuth discovery", () => {
	it("names Clerk as the authorization server for /mcp", async () => {
		const response = await handleWellKnownRequest(
			new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`),
			{ issuer: "https://clerk.example" },
		);
		expect(await response.json()).toMatchObject({
			resource: `${ORIGIN}/mcp`,
			authorization_servers: ["https://clerk.example"],
			scopes_supported: expect.arrayContaining(["helm:read", "helm:write"]),
		});
	});
});
