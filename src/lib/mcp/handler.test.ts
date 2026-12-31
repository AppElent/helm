// @vitest-environment node

import { MESSAGES } from "@helm/core/messages";
import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	callTool,
	fakeBackend,
	modern,
	ORIGIN,
	options,
	READ,
	READ_WRITE,
	result,
	rpc,
	send,
	type ToolResult,
	toolNames,
} from "../../../test/mcp";
import { handleHelmMcpRequest, MAX_REQUEST_BODY_BYTES } from "./handler";
import { HELM_MCP_TOOLS } from "./server";
import { skillCatalogFor } from "./skills";
import type { HelmBackend } from "./tools/define";
import { handleWellKnownRequest } from "./wellKnown";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/cloudflare", () => sentry);

beforeEach(() => {
	sentry.captureException.mockClear();
	vi.spyOn(console, "error").mockImplementation(() => {});
});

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
			"get_profile",
			"list_answers",
			"list_open_items",
			"list_routes",
			"show_connections",
			"show_inbox",
			"show_item",
		]);
	});

	it("lists the delegate and card tools with a write grant", async () => {
		const names = await toolNames(READ_WRITE);
		expect(names).toEqual(HELM_MCP_TOOLS.map((t) => t.name).sort());
		expect(names).toEqual([
			"ack_answer",
			"ack_note",
			"answer_for_user",
			"answer_item",
			"ask_item",
			"attach_thread",
			"get_current_user",
			"get_item",
			"get_profile",
			"list_answers",
			"list_open_items",
			"list_routes",
			"post_item",
			"post_prompt",
			"propose_setup",
			"resolve_item",
			"show_connections",
			"show_inbox",
			"show_item",
			"update_item",
		]);
		expect(await toolNames(["helm:write"])).toEqual(names);
	});

	it("routes delegated decisions through the authenticated action with the reviewed head", async () => {
		const args = {
			itemId: "item_1",
			itemVersion: "2026-12-15T12:34:56.123Z",
			choiceIndex: 0,
			reason: "Tests passed.",
			headSha: "a".repeat(40),
		};
		const backend = fakeBackend({
			"delegation:answerForUser": () => ({
				via: "delegate",
				at: 0,
				comment: args.reason,
			}),
		});
		const out = await callTool(backend, "answer_for_user", args);
		expect(backend.calls).toEqual([
			{
				kind: "action",
				name: "delegation:answerForUser",
				args: { ...args, itemVersion: Date.parse(args.itemVersion) },
			},
		]);
		expect(out.structuredContent).toEqual({
			answer: {
				via: "delegate",
				at: "1970-01-01T00:00:00.000Z",
				comment: args.reason,
			},
		});
	});

	it("rejects invalid versions, missing and blank reasons, and reserved kinds before calling Convex", async () => {
		const backend = fakeBackend();
		for (const reason of [undefined, "  "]) {
			const out = await callTool(backend, "answer_for_user", {
				itemId: "item_1",
				choiceIndex: 0,
				itemVersion: "2026-12-15T12:34:56.123Z",
				reason,
			});
			expect(out.isError).toBe(true);
		}
		for (const itemVersion of [undefined, "invalid", "2026-12-15T12:34:56Z"]) {
			const out = await callTool(backend, "answer_for_user", {
				itemId: "item_1",
				choiceIndex: 0,
				itemVersion,
				reason: "Ready.",
			});
			expect(out.isError).toBe(true);
		}
		for (const kind of ["setup", "ruleReview"]) {
			const out = await callTool(backend, "post_item", {
				dedupeKey: kind,
				kind,
				title: "Test",
			});
			expect(out.isError).toBe(true);
		}
		expect(backend.calls).toEqual([]);
	});

	it("keeps delegate refusals machine readable", async () => {
		const backend = fakeBackend({
			"delegation:answerForUser": () => {
				throw new ConvexError({ code: "delegateNotAllowed" });
			},
		});
		const out = await callTool(backend, "answer_for_user", {
			itemId: "item_1",
			choiceIndex: 0,
			itemVersion: "2026-12-15T12:34:56.123Z",
			reason: "Ready.",
		});
		expect(out.isError).toBe(true);
		expect(out.structuredContent).toEqual({
			error: { code: "delegateNotAllowed" },
		});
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

	it("passes a T3 thread link on a T3 thread ref and refuses it elsewhere (APP-1087)", async () => {
		const thread = "t3-thread://v2/env/thread:project:a:b";
		const backend = fakeBackend();
		const ok = await callTool(backend, "update_item", {
			itemId: "item_1",
			refs: [{ kind: "thread", provider: "t3", externalId: "b", url: thread }],
		});
		expect(ok.isError).toBeFalsy();
		expect(backend.calls[0]?.args).toMatchObject({
			patch: { refs: [{ url: thread }] },
		});
		for (const ref of [
			{ kind: "issue", provider: "t3", url: thread },
			{ kind: "thread", provider: "t3", url: "javascript:alert(1)" },
			{ kind: "thread", provider: "t3", url: "t3-thread://v1/env/b" },
		]) {
			const refused = fakeBackend();
			const out = await callTool(refused, "update_item", {
				itemId: "item_1",
				refs: [{ ...ref, externalId: "b" }],
			});
			expect(out.isError).toBe(true);
			expect(refused.calls).toEqual([]);
		}
	});

	it("passes an exact get_item timestamp to resolve and rejects malformed versions", async () => {
		const backend = fakeBackend();
		const args = {
			itemId: "item_1",
			outcome: "obsolete",
			note: "Replaced by #58",
		};
		const expectedUpdatedAt = "2026-12-11T19:43:30.738Z";
		const output = await callTool(backend, "resolve_item", {
			...args,
			expectedUpdatedAt,
		});
		expect(output.isError).toBeFalsy();
		expect(backend.calls[0]).toMatchObject({
			name: "items:resolve",
			args: { ...args, itemVersion: Date.parse(expectedUpdatedAt) },
		});
		const invalid = await callTool(backend, "resolve_item", {
			...args,
			expectedUpdatedAt: "yesterday",
		});
		expect(invalid.isError).toBe(true);
		expect(backend.calls).toHaveLength(1);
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

	it("marks listed answers and notes fetched with a write grant, not with read only", async () => {
		const writer = fakeBackend();
		const out = await callTool(writer, "list_answers", {
			mine: true,
			since: "2026-11-30T00:00:00Z",
		});
		expect(writer.calls.map((c) => c.name)).toEqual([
			"answers:list",
			"notes:list",
			"answers:markFetched",
			"notes:markFetched",
		]);
		const args = { mine: true, since: Date.parse("2026-11-30T00:00:00Z") };
		expect(writer.calls[0]?.args).toEqual(args);
		expect(writer.calls[1]?.args).toEqual(args);
		expect(writer.calls[2]?.args).toEqual({ answerIds: ["answer_1"] });
		expect(writer.calls[3]?.args).toEqual({ noteIds: ["note_1"] });
		expect(out.structuredContent).toMatchObject({
			answers: [{ answer: { at: "2026-11-30T11:00:00.000Z" } }],
			notes: [
				{
					note: { id: "note_1", waiting: true, at: "2026-11-30T10:30:00.000Z" },
					item: { id: "item_1" },
				},
			],
		});
		const reader = fakeBackend();
		await callTool(reader, "list_answers", {}, READ);
		expect(reader.calls.map((c) => c.name)).toEqual([
			"answers:list",
			"notes:list",
		]);
	});

	it("marks waiting notes read by get_item fetched, with a write grant only", async () => {
		const writer = fakeBackend();
		await callTool(writer, "get_item", { itemId: "item_1" });
		expect(writer.calls.map((c) => [c.name, c.args])).toEqual([
			["items:get", { itemId: "item_1" }],
			["notes:markFetched", { noteIds: ["note_1"] }],
		]);
		const reader = fakeBackend();
		await callTool(reader, "get_item", { itemId: "item_1" }, READ);
		expect(reader.calls.map((c) => c.name)).toEqual(["items:get"]);
	});

	it("acknowledges a note with its reply", async () => {
		const backend = fakeBackend();
		const out = await callTool(backend, "ack_note", {
			noteId: "note_1",
			result: "Antwoord in de details gezet",
		});
		expect(backend.calls).toEqual([
			{
				kind: "mutation",
				name: "notes:ack",
				args: { noteId: "note_1", result: "Antwoord in de details gezet" },
			},
		]);
		expect(out.structuredContent).toMatchObject({
			note: { id: "note_1", waiting: false },
		});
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

describe("setup proposals (APP-1176)", () => {
	const change = {
		connections: [
			{ ref: "c1", name: "T3 factory", url: "https://t3.example.com/wake" },
		],
		routes: [
			{
				op: "add",
				name: "Testen",
				match: { section: "test" },
				actions: [{ type: "callback.notify", connection: { ref: "c1" } }],
			},
		],
	};
	const proposed = () => ({
		item: { ...ITEM_SETUP },
		created: true,
		counts: {
			connectionsAdded: 1,
			routesAdded: 1,
			routesChanged: 0,
			routesDisabled: 0,
			total: 2,
		},
	});
	const ITEM_SETUP = { id: "item_9", title: "Set Helm up", kind: "setup" };

	it("lists routes through Convex for a read-only token", async () => {
		const backend = fakeBackend({
			"routes:overview": () => [
				{ id: "route_1", name: "Keuzes", updatedAt: 0 },
			],
		});
		const out = await callTool(backend, "list_routes", {}, READ);
		expect(backend.calls[0]).toMatchObject({ name: "routes:overview" });
		expect(out.structuredContent).toMatchObject({
			routes: [{ id: "route_1", name: "Keuzes" }],
		});
	});

	it("proposes a change and answers with counts, never a secret", async () => {
		const backend = fakeBackend({ "setupProposals:propose": proposed });
		const out = await callTool(backend, "propose_setup", {
			key: "setup:factory",
			title: "Set Helm up",
			change,
		});
		expect(out.isError).toBeUndefined();
		expect(backend.calls[0]).toMatchObject({
			kind: "action",
			name: "setupProposals:propose",
			args: { key: "setup:factory", change },
		});
		expect(out.structuredContent).toMatchObject({
			itemId: "item_9",
			counts: { total: 2 },
		});
		expect(out.content[0]?.text).toContain("2 changes");
		expect(out.content[0]?.text).toContain(
			"You approve setup in the Helm app.",
		);
	});

	it.each([
		[
			"an OAuth connection",
			{ connections: [{ ...change.connections[0], kind: "oauth" }] },
		],
		[
			"a secret",
			{ connections: [{ ...change.connections[0], secret: "whsec_x" }] },
		],
		["a setting", { routes: [], settings: { locale: "en" } }],
		["deleting a connection", { routes: [], deleteConnections: ["conn_1"] }],
	])(
		"refuses %s with setupNotAllowed before calling Convex",
		async (_, extra) => {
			const backend = fakeBackend({ "setupProposals:propose": proposed });
			const out = await callTool(backend, "propose_setup", {
				key: "k",
				title: "t",
				change: { ...change, ...extra },
			});
			expect(out.isError).toBe(true);
			expect(out.content[0]?.text).toContain("(setupNotAllowed)");
			expect(backend.calls).toEqual([]);
		},
	);

	it("posts a Claude Code prompt through prompts.post", async () => {
		const backend = fakeBackend({
			"prompts:post": () => ({
				item: { id: "item_7", kind: "permission", createdAt: 0 },
				created: true,
			}),
		});
		const out = await callTool(backend, "post_prompt", {
			dedupeKey: "claude:s1:p1",
			kind: "permission",
			tool: "Bash",
			body: "git push origin feat/x",
			folder: "~/Developer/helm",
			app: "helm",
			sessionId: "s1",
		});
		expect(out.isError).toBeUndefined();
		expect(backend.calls[0]).toMatchObject({
			kind: "mutation",
			name: "prompts:post",
			args: { kind: "permission", tool: "Bash", sessionId: "s1" },
		});
		expect(out.structuredContent).toMatchObject({
			item: { id: "item_7", createdAt: "1970-01-01T00:00:00.000Z" },
			created: true,
		});
	});

	it("refuses a plan over the details limit before calling Convex", async () => {
		const backend = fakeBackend();
		const out = await callTool(backend, "post_prompt", {
			dedupeKey: "claude:s1:p2",
			kind: "plan",
			body: "x".repeat(20001),
			sessionId: "s1",
		});
		expect(out.isError).toBe(true);
		expect(backend.calls).toEqual([]);
	});

	it.each(["plan", "permission"])("keeps %s out of post_item", async (kind) => {
		const backend = fakeBackend();
		const out = await callTool(backend, "post_item", {
			dedupeKey: "k",
			kind,
			title: "t",
		});
		expect(out.isError).toBe(true);
		expect(backend.calls).toEqual([]);
	});

	it("keeps setup out of post_item", async () => {
		const backend = fakeBackend();
		const out = await callTool(backend, "post_item", {
			dedupeKey: "k",
			kind: "setup",
			title: "t",
		});
		expect(out.isError).toBe(true);
		expect(backend.calls).toEqual([]);
	});
});

describe("skills", () => {
	it("lists write skills only with a write grant", async () => {
		const list = async (scopes: string[]) => {
			const { result } = await send<{
				skills: { frontmatter: { name: string } }[];
			}>(modern("skills/list"), undefined, scopes);
			return result?.skills.map((s) => s.frontmatter.name).sort();
		};
		expect(await list(READ)).toEqual(["process-answers", "whats-open"]);
		expect(await list(READ_WRITE)).toEqual([
			"answer-on-behalf",
			"post-a-decision",
			"process-answers",
			"set-up-a-callback",
			"set-up-helm",
			"triage-feedback",
			"wait-for-an-answer",
			"whats-open",
		]);
	});

	it("serves a write skill only to callers with a write grant", async () => {
		const uri = "skill://post-a-decision/SKILL.md";
		const read = await send<{ contents: { text: string }[] }>(
			modern("resources/read", { uri }),
		);
		expect(read.result?.contents[0]?.text).toContain("name: post-a-decision");
		for (const method of ["skills/get", "resources/read"]) {
			const denied = await send(modern(method, { uri }), undefined, READ);
			expect(denied.error?.code).toBe(-32602);
		}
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

describe("Convex down (APP-2159)", () => {
	const private_ = "Private item title: salary review";

	/** Every call fails as the Convex HTTP client did, body in the message. */
	function down(
		error: () => Error = () =>
			new Error(
				`[Request ID: 8139e98696d8cd20] Server Error: You have exceeded the free plan limits. ${private_}`,
			),
	): HelmBackend & { calls: number } {
		const backend = {
			calls: 0,
			query: undefined as never,
			mutation: undefined as never,
			action: undefined as never,
		};
		const fail = async () => {
			backend.calls += 1;
			throw error();
		};
		backend.query = fail as never;
		backend.mutation = fail as never;
		backend.action = fail as never;
		return backend;
	}

	const calls = [
		["list_open_items", {}],
		["post_item", { dedupeKey: "k", kind: "choice", title: "t" }],
		["update_item", { itemId: "item_1", status: "open" }],
	] as const;

	for (const [name, args] of calls) {
		for (const transport of ["legacy", "modern"] as const) {
			it(`answers ${name} with a tool error and reports it once (${transport})`, async () => {
				const reply =
					transport === "legacy"
						? await callTool(down(), name, args)
						: (
								await send<ToolResult>(
									modern("tools/call", { name, arguments: args }),
									down(),
								)
							).result;
				expect(reply).toMatchObject({ isError: true });
				expect(reply?.content[0]?.text).toBe("The Helm tool failed.");
				expect(sentry.captureException).toHaveBeenCalledTimes(1);
				expect(sentry.captureException).toHaveBeenCalledWith(
					expect.any(Error),
					{ tags: { mcp_step: "tool", mcp_tool: name } },
				);
			});
		}
	}

	it("keeps a frame-shaped line of the response body out of the stack", async () => {
		await callTool(
			down(
				() => new Error(`Server Error\n    at ${private_} (worker.js:42:1)`),
			),
			"list_open_items",
			{},
		);
		const [sent] = sentry.captureException.mock.calls[0] as [Error];
		expect(sent.stack).not.toContain(private_);
		expect(sent.stack).toMatch(/\n\s+at /);
	});

	it("sends Sentry the stack and Convex request id, never the response body", async () => {
		await callTool(down(), "list_open_items", {});
		const [sent] = sentry.captureException.mock.calls[0] as [Error];
		expect(sent.message).toBe(
			"Helm MCP tool failed (Error, Convex request 8139e98696d8cd20)",
		);
		expect(sent.stack).not.toContain(private_);
		expect(sent.stack).toMatch(/\n\s+at /);
	});

	for (const transport of ["legacy", "modern"] as const) {
		it(`still lists and gets prompts, in English, and reports once (${transport})`, async () => {
			const request =
				transport === "legacy"
					? rpc("prompts/get", { name: "whats-open" })
					: modern("prompts/get", { name: "whats-open" });
			const got = await send<{
				messages: { content: { text: string } }[];
			}>(request, down());
			expect(got.result?.messages).toHaveLength(1);
			expect(got.result?.messages[0]?.content.text).toBe(
				MESSAGES.en.mcpPrompts.whatsOpen.text,
			);
			expect(sentry.captureException).toHaveBeenCalledTimes(1);
			expect(sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
				tags: { mcp_step: "prompts" },
			});
		});
	}

	for (const transport of ["legacy", "modern"] as const) {
		it(`still lists prompts and reports once (${transport})`, async () => {
			const request =
				transport === "legacy" ? rpc("prompts/list") : modern("prompts/list");
			const listed = await send<{ prompts: { name: string }[] }>(
				request,
				down(),
			);
			expect(listed.result?.prompts.map((p) => p.name)).toEqual([
				"whats-open",
				"summarize-item",
				"propose-decision",
			]);
			expect(sentry.captureException).toHaveBeenCalledTimes(1);
		});
	}

	it("does not report Helm's own refusals, in tools or prompts", async () => {
		const refusal = () => new ConvexError({ code: "signInRequired" });
		await callTool(down(refusal), "list_open_items", {});
		await send(modern("prompts/list"), down(refusal));
		expect(sentry.captureException).not.toHaveBeenCalled();
	});

	it("reads nothing for a modern request the SDK refuses before serving it", async () => {
		const backend = down();
		const request = modern("prompts/list");
		request.headers.delete("mcp-method");
		const response = await handleHelmMcpRequest(request, options(backend));
		expect(response.status).toBe(400);
		expect(backend.calls).toBe(0);
		expect(sentry.captureException).not.toHaveBeenCalled();
	});
});
