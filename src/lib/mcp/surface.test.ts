// @vitest-environment node
import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import {
	ANSWER,
	type Call,
	callTool,
	fakeBackend,
	ITEM,
	modern,
	ORIGIN,
	options,
	READ,
	READ_WRITE,
	result,
	rpc,
	send,
} from "../../../test/mcp";
import { handleHelmMcpRequest } from "./handler";
import { claudeViewDomain } from "./views/resources";

const NL_PROFILE = {
	"profiles:viewer": () => ({
		status: "allowed",
		profile: { name: "Eric", locale: "nl", timezone: "Europe/Amsterdam" },
	}),
};

const CONNECTIONS = {
	"connections:status": () => ({
		connections: [
			{
				id: "conn_linear",
				kind: "issues",
				provider: "linear",
				name: "Linear",
				account: "appelent",
				status: "active",
				lastUsedAt: Date.parse("2026-11-30T11:00:00Z"),
			},
			{
				id: "conn_github",
				kind: "code",
				provider: "github",
				name: "GitHub",
				status: "error",
			},
		],
		agents: [{ name: "T3", lastPostedAt: Date.parse("2026-11-30T10:00:00Z") }],
	}),
};

const answers = (calls: Call[]) =>
	calls.filter((call) => call.name === "items:answer");

type Tool = {
	name: string;
	_meta?: { ui?: { resourceUri?: string; visibility?: string[] } };
};

async function listTools(scopes = READ_WRITE) {
	return (
		await result<{ tools: Tool[] }>(
			await handleHelmMcpRequest(
				rpc("tools/list"),
				options(fakeBackend(), scopes),
			),
		)
	).tools;
}

describe("MCP views", () => {
	it("links each view tool to its view, and hides answer_item from the model", async () => {
		const tools = Object.fromEntries(
			(await listTools()).map((tool) => [tool.name, tool._meta?.ui]),
		);
		expect(tools.show_item?.resourceUri).toBe("ui://helm/item");
		expect(tools.show_inbox?.resourceUri).toBe("ui://helm/inbox");
		expect(tools.show_connections?.resourceUri).toBe("ui://helm/connections");
		expect(tools.answer_item?.visibility).toEqual(["app"]);
		expect(tools.get_item).toBeUndefined();
	});

	it("does not list answer_item to a client that shows no views", async () => {
		const names = async (capabilities: Record<string, unknown>) =>
			(
				await result<{ tools: Tool[] }>(
					await handleHelmMcpRequest(
						modern("tools/list", {}, capabilities),
						options(fakeBackend(), READ_WRITE),
					),
				)
			).tools.map((tool) => tool.name);
		expect(await names({})).not.toContain("answer_item");
		expect(await names({})).toContain("ask_item");
		expect(await names({})).toContain("answer_for_user");
		expect(
			await names({
				extensions: {
					"io.modelcontextprotocol/ui": {
						mimeTypes: ["text/html;profile=mcp-app"],
					},
				},
			}),
		).toContain("answer_item");
	});

	it("serves one self-contained view document per view, on Claude's view domain", async () => {
		const read = await result<{
			contents: {
				mimeType: string;
				text: string;
				_meta: { ui: { domain: string } };
			}[];
		}>(
			await handleHelmMcpRequest(
				rpc("resources/read", { uri: "ui://helm/inbox" }),
				options(fakeBackend(), READ),
			),
		);
		const [content] = read.contents;
		expect(content?.mimeType).toBe("text/html;profile=mcp-app");
		expect(content?.text).toContain('data-view="inbox"');
		expect(content?.text).not.toMatch(/<script[^>]+src=/);
		expect(content?._meta.ui.domain).toBe(
			await claudeViewDomain(`${ORIGIN}/mcp`),
		);
		expect(content?._meta.ui.domain).toMatch(
			/^[0-9a-f]{32}\.claudemcpcontent\.com$/,
		);
	});

	it("marks a delegate answer in the card and text fallback", async () => {
		const answer = {
			...ANSWER,
			via: "delegate",
			delegate: { clientId: "client_2", name: "Agent B" },
			rule: { id: "rule_1", name: "Names" },
			comment: "Shorter.",
		};
		const backend = fakeBackend({
			"items:get": () => ({
				item: { ...ITEM, status: "answered" },
				answer,
				deliveries: [],
			}),
		});
		const out = await callTool(backend, "show_item", { itemId: ITEM.id }, READ);
		expect(out.structuredContent).toMatchObject({
			answer: {
				delegate: answer.delegate,
				rule: answer.rule,
				comment: answer.comment,
			},
		});
		expect(out.content[0]?.text).toContain(
			"on your behalf · 2026-11-30T11:00:00.000Z\nAgent B chose Helm\nrule Names\nReason: Shorter.",
		);
	});

	it("shows an item as a card, with a text fallback in the user's language", async () => {
		const english = await callTool(fakeBackend(), "show_item", {
			itemId: "item_1",
		});
		expect(english.structuredContent).toMatchObject({
			view: "item",
			locale: "en",
			canWrite: true,
			helmUrl: ORIGIN,
			item: {
				id: "item_1",
				appOnly: false,
				agent: "T3",
				options: [{ label: "Helm" }, { label: "Rudder" }],
			},
		});
		expect(english.content[0]?.text).toBe(
			[
				"Pick a name (Decisions)",
				"1. Helm",
				"2. Rudder",
				`Helm: ${ORIGIN}/i/item_1`,
			].join("\n"),
		);
		const dutch = await callTool(
			fakeBackend({
				...NL_PROFILE,
				"items:get": () => ({
					item: {
						...ITEM,
						question: "Welke naam?",
						why: "Jij kiest namen.",
						recommended: 1,
						options: [
							{ label: "Helm" },
							{ label: "Rudder", consequence: "Nieuwe domeinnaam." },
						],
					},
					answer: null,
					deliveries: [],
				}),
			}),
			"show_item",
			{ itemId: "item_1" },
			READ,
		);
		expect(dutch.structuredContent).toMatchObject({
			locale: "nl",
			canWrite: false,
		});
		expect(dutch.content[0]?.text).toBe(
			[
				"Pick a name (Keuzes)",
				"Welke naam?",
				"Waarom jij: Jij kiest namen.",
				"1. Helm",
				"2. Rudder [Advies] — Nieuwe domeinnaam.",
				`Helm: ${ORIGIN}/i/item_1`,
			].join("\n"),
		);
	});

	it("marks merge, release, design and datamodel items app-only", async () => {
		for (const kind of ["merge", "release", "design", "datamodel"]) {
			const out = await callTool(
				fakeBackend({
					"items:get": () => ({
						item: {
							...ITEM,
							kind,
							section: kind === "datamodel" ? "design" : kind,
						},
						answer: null,
						deliveries: [],
					}),
				}),
				"show_item",
				{ itemId: "item_1" },
			);
			expect(out.structuredContent).toMatchObject({ item: { appOnly: true } });
		}
	});

	it("answers through the same Convex answer as the app, marked as a view answer", async () => {
		const backend = fakeBackend({
			"items:answer": () => ANSWER,
			"items:get": () => ({
				item: { ...ITEM, status: "answered" },
				answer: ANSWER,
				deliveries: [{ action: "callback.notify" }],
			}),
		});
		const out = await callTool(backend, "answer_item", {
			itemId: "item_1",
			choiceIndex: 0,
			itemVersion: ITEM.updatedAt,
			comment: "  go  ",
		});
		expect(answers(backend.calls)).toEqual([
			{
				kind: "mutation",
				name: "items:answer",
				args: {
					itemId: "item_1",
					choiceIndex: 0,
					itemVersion: ITEM.updatedAt,
					comment: "go",
					via: "view",
				},
			},
		]);
		expect(out.structuredContent).toMatchObject({
			view: "item",
			answer: { choice: "Helm", actions: ["callback.notify"] },
		});
	});

	it("gives the view Helm's refusal code, and refuses a read-only token", async () => {
		const refused = await callTool(
			fakeBackend({
				"items:answer": () => {
					throw new ConvexError({ code: "openInHelm" });
				},
			}),
			"answer_item",
			{ itemId: "item_1", choiceIndex: 0, itemVersion: 1 },
		);
		expect(refused).toMatchObject({
			isError: true,
			structuredContent: { error: { code: "openInHelm" } },
		});
		const reader = fakeBackend();
		const response = await handleHelmMcpRequest(
			rpc("tools/call", {
				name: "answer_item",
				arguments: { itemId: "item_1", choiceIndex: 0, itemVersion: 1 },
			}),
			options(reader, READ),
		);
		const body = (await response.json()) as {
			result?: { isError?: boolean };
			error?: unknown;
		};
		expect(body.error ?? body.result?.isError).toBeTruthy();
		expect(answers(reader.calls)).toEqual([]);
	});

	it("groups the inbox by section, oldest first, three per section", async () => {
		const at = (hours: number) =>
			Date.parse("2026-11-30T12:00:00Z") - hours * 3600_000;
		const items = [
			...[5, 50, 2, 30].map((hours, i) => ({
				...ITEM,
				id: `choice_${i}`,
				waitingSince: at(hours),
				blocksWork: i === 0,
			})),
			{
				...ITEM,
				id: "test_1",
				section: "test",
				kind: "test",
				waitingSince: at(1),
			},
			{
				...ITEM,
				id: "triaged_1",
				section: "triaged",
				kind: "triage",
				uncertainty: "Twijfel",
				waitingSince: at(3),
			},
		];
		const out = await callTool(
			fakeBackend({ "items:listOpen": () => items }),
			"show_inbox",
			{},
		);
		expect(out.structuredContent).toMatchObject({
			view: "inbox",
			open: 6,
			blocking: 1,
			oldest: at(50),
			sections: [
				{
					key: "choice",
					open: 4,
					blocking: 1,
					items: [{ id: "choice_1" }, { id: "choice_3" }, { id: "choice_0" }],
				},
				{ key: "test", open: 1 },
				{ key: "triaged", open: 1, unsure: 1 },
			],
		});
		expect(out.content[0]?.text).toContain("Decisions: 4 (1 blocks work)");
		const empty = await callTool(
			fakeBackend({ ...NL_PROFILE, "items:listOpen": () => [] }),
			"show_inbox",
			{},
		);
		expect(empty.content[0]?.text).toBe("Niets wacht op jou.");
	});

	it("shows connection status without secrets", async () => {
		const out = await callTool(
			fakeBackend(CONNECTIONS),
			"show_connections",
			{},
			READ,
		);
		expect(out.structuredContent).toMatchObject({
			view: "connections",
			needsAttention: 1,
			agents: [{ name: "T3" }],
		});
		expect(out.content[0]?.text).toContain(
			"- Code: GitHub (github) — Error · id: conn_github",
		);
		expect(out.structuredContent).toMatchObject({
			connections: [{ id: "conn_linear" }, { id: "conn_github" }],
		});
	});

	it("posts with a callback connection id read from show_connections", async () => {
		const backend = fakeBackend({
			"connections:status": () => ({
				connections: [
					{
						id: "conn_t3",
						kind: "callback",
						provider: "webhook",
						name: "T3",
						status: "active",
					},
				],
				agents: [],
			}),
		});
		const shown = await callTool(backend, "show_connections", {});
		const { connections } = shown.structuredContent as {
			connections: { id: string; kind: string }[];
		};
		const id = connections.find((c) => c.kind === "callback")?.id;
		expect(shown.content[0]?.text).toContain("id: conn_t3");
		const out = await callTool(backend, "post_item", {
			dedupeKey: "choice:name",
			kind: "choice",
			title: "Pick a name",
			callback: { connectionId: id },
		});
		expect(out.isError).toBeUndefined();
		expect(backend.calls.at(-1)).toMatchObject({
			name: "items:post",
			args: { callback: { connectionId: "conn_t3" } },
		});
	});

	it("returns the user's profile", async () => {
		const out = await callTool(
			fakeBackend(NL_PROFILE),
			"get_profile",
			{},
			READ,
		);
		expect(out.structuredContent).toEqual({
			locale: "nl",
			name: "Eric",
			timeZone: "Europe/Amsterdam",
		});
	});
});

type CallResult = {
	resultType?: string;
	inputRequests?: Record<
		string,
		{
			method: string;
			params: {
				message: string;
				requestedSchema: {
					properties: { choice: { oneOf: { const: string; title: string }[] } };
				};
			};
		}
	>;
	isError?: boolean;
	structuredContent?: Record<string, unknown>;
};

const ELICIT = { elicitation: { form: {} } };
const KEY = `answer-${ITEM.id}-${ITEM.updatedAt}`;
const ask = (extra: Record<string, unknown> = {}) => ({
	name: "ask_item",
	arguments: { itemId: "item_1" },
	...extra,
});

function askBackend(item: Record<string, unknown> = {}) {
	return fakeBackend({
		"items:get": () => ({
			item: { ...ITEM, recommended: 1, ...item },
			answer: null,
			deliveries: [],
		}),
		"items:answer": () => ANSWER,
	});
}

describe("elicitation", () => {
	it("asks the item's question as a form, and answers once after accept", async () => {
		const backend = askBackend();
		const first = await send<CallResult>(
			modern("tools/call", ask(), ELICIT),
			backend,
		);
		expect(first.result?.resultType).toBe("input_required");
		const request = first.result?.inputRequests?.[KEY];
		expect(request?.method).toBe("elicitation/create");
		expect(request?.params.message).toBe("Pick a name");
		expect(request?.params.requestedSchema.properties.choice.oneOf).toEqual([
			{ const: "0", title: "Helm" },
			{ const: "1", title: "Rudder (recommended)" },
		]);
		expect(answers(backend.calls)).toEqual([]);

		const retry = await send<CallResult>(
			modern(
				"tools/call",
				ask({
					inputResponses: {
						[KEY]: { action: "accept", content: { choice: "1", note: "ok" } },
					},
				}),
				ELICIT,
			),
			backend,
		);
		expect(retry.result?.structuredContent).toMatchObject({
			asked: true,
			answered: true,
		});
		expect(answers(backend.calls)).toEqual([
			{
				kind: "mutation",
				name: "items:answer",
				args: {
					itemId: "item_1",
					choiceIndex: 1,
					itemVersion: ITEM.updatedAt,
					comment: "ok",
					via: "elicitation",
				},
			},
		]);
	});

	it.each([
		["declines", { action: "decline" }],
		["cancels", { action: "cancel" }],
		["picks no option", { action: "accept", content: { choice: "7" } }],
	])("answers nothing when the user %s", async (_, response) => {
		const backend = askBackend();
		const reply = await send<CallResult>(
			modern(
				"tools/call",
				ask({ inputResponses: { [KEY]: response } }),
				ELICIT,
			),
			backend,
		);
		expect(reply.result?.structuredContent).toMatchObject({
			asked: true,
			answered: false,
		});
		expect(answers(backend.calls)).toEqual([]);
	});

	it("asks again, and answers nothing, when the item changed between the two round trips", async () => {
		const backend = askBackend({ updatedAt: ITEM.updatedAt + 1 });
		const reply = await send<CallResult>(
			modern(
				"tools/call",
				ask({
					inputResponses: {
						[KEY]: { action: "accept", content: { choice: "0" } },
					},
				}),
				ELICIT,
			),
			backend,
		);
		expect(reply.result?.resultType).toBe("input_required");
		expect(Object.keys(reply.result?.inputRequests ?? {})).toEqual([
			`answer-${ITEM.id}-${ITEM.updatedAt + 1}`,
		]);
		expect(answers(backend.calls)).toEqual([]);
	});

	it("asks in the user's language", async () => {
		const backend = fakeBackend({
			...NL_PROFILE,
			"items:get": () => ({
				item: { ...ITEM, recommended: 0 },
				answer: null,
				deliveries: [],
			}),
		});
		const reply = await send<CallResult>(
			modern("tools/call", ask(), ELICIT),
			backend,
		);
		expect(
			reply.result?.inputRequests?.[KEY]?.params.requestedSchema.properties
				.choice.oneOf[0]?.title,
		).toBe("Helm (advies)");
	});

	it("does not ask a client without form elicitation, nor about an app-only item", async () => {
		for (const [capabilities, item, reason] of [
			[{}, {}, "unsupported"],
			[{ elicitation: { url: {} } }, {}, "unsupported"],
			[ELICIT, { kind: "merge", section: "merge" }, "openInHelm"],
			[ELICIT, { status: "answered" }, "closed"],
		] as const) {
			const backend = askBackend(item);
			const reply = await send<CallResult>(
				modern("tools/call", ask(), capabilities),
				backend,
			);
			expect(reply.result?.resultType).not.toBe("input_required");
			expect(reply.result?.structuredContent).toMatchObject({
				asked: false,
				reason,
			});
			expect(answers(backend.calls)).toEqual([]);
		}
	});
});

describe("resources, prompts and completions", () => {
	it("reads the inbox, an item and a section as the token's user", async () => {
		const backend = fakeBackend();
		const inbox = await send<{ contents: { text: string }[] }>(
			modern("resources/read", { uri: "helm://inbox" }),
			backend,
			READ,
		);
		expect(JSON.parse(inbox.result?.contents[0]?.text ?? "{}")).toMatchObject({
			open: 1,
			items: [{ id: "item_1", waitingSince: "2026-11-30T10:00:00.000Z" }],
		});
		const item = await send<{ contents: { text: string }[] }>(
			modern("resources/read", { uri: "helm://item/item_1" }),
			backend,
			READ,
		);
		expect(JSON.parse(item.result?.contents[0]?.text ?? "{}")).toMatchObject({
			item: { id: "item_1" },
		});
		const section = await send<{ contents: { text: string }[] }>(
			modern("resources/read", { uri: "helm://section/choice" }),
			backend,
			READ,
		);
		expect(JSON.parse(section.result?.contents[0]?.text ?? "{}")).toMatchObject(
			{
				section: "choice",
				open: 1,
			},
		);
		expect(backend.calls.at(-1)?.args).toMatchObject({ section: "choice" });
	});

	it("reads someone else's item and an unknown section as not found", async () => {
		const backend = fakeBackend({
			"items:get": () => {
				throw new ConvexError({ code: "notFound" });
			},
		});
		for (const uri of ["helm://item/item_9", "helm://section/nope"]) {
			const reply = await send(
				modern("resources/read", { uri }),
				backend,
				READ,
			);
			// 2026-07-28 reports a missing resource as invalid params.
			expect(reply.error?.code).toBe(-32602);
			expect(reply.error?.message).toMatch(/not found/i);
		}
	});

	it("lists item resources and the resource templates", async () => {
		const list = await send<{ resources: { uri: string }[] }>(
			modern("resources/list"),
			undefined,
			READ,
		);
		const uris = list.result?.resources.map((r) => r.uri) ?? [];
		expect(uris).toEqual(
			expect.arrayContaining([
				"helm://inbox",
				"helm://item/item_1",
				"helm://section/choice",
				"ui://helm/item",
			]),
		);
		const templates = await send<{
			resourceTemplates: { uriTemplate: string }[];
		}>(modern("resources/templates/list"), undefined, READ);
		expect(
			templates.result?.resourceTemplates.map((t) => t.uriTemplate).sort(),
		).toEqual(["helm://item/{id}", "helm://section/{key}", "skill://{+path}"]);
	});

	it("names prompts in the user's language", async () => {
		const english = await send<{ prompts: { name: string; title: string }[] }>(
			modern("prompts/list"),
			undefined,
			READ,
		);
		expect(english.result?.prompts.map((p) => [p.name, p.title])).toEqual([
			["whats-open", "What is open for me"],
			["summarize-item", "Summarise this item"],
			["propose-decision", "Propose a decision"],
		]);
		const dutch = await send<{ prompts: { title: string }[] }>(
			modern("prompts/list"),
			fakeBackend(NL_PROFILE),
			READ,
		);
		expect(dutch.result?.prompts.map((p) => p.title)).toEqual([
			"Wat staat er voor me open",
			"Vat dit item samen",
			"Stel een besluit voor",
		]);
		const got = await send<{ messages: { content: { text: string } }[] }>(
			modern("prompts/get", {
				name: "summarize-item",
				arguments: { itemId: "item_1" },
			}),
			fakeBackend(NL_PROFILE),
			READ,
		);
		expect(got.result?.messages[0]?.content.text).toContain(
			"Lees Helm-item item_1 met get_item",
		);
	});

	it("completes item ids, sections and apps from the user's open items", async () => {
		const backend = fakeBackend({
			"items:listOpen": () => [
				{ ...ITEM, app: "Gather" },
				{ ...ITEM, id: "item_2", title: "Rename the gate", app: "Foundry" },
			],
		});
		const complete = async (ref: unknown, name: string, value: string) =>
			(
				await send<{ completion: { values: string[] } }>(
					modern("completion/complete", { ref, argument: { name, value } }),
					backend,
					READ,
				)
			).result?.completion.values;
		expect(
			await complete(
				{ type: "ref/prompt", name: "summarize-item" },
				"itemId",
				"gate",
			),
		).toEqual(["item_2"]);
		expect(
			await complete(
				{ type: "ref/prompt", name: "propose-decision" },
				"app",
				"g",
			),
		).toEqual(["Gather"]);
		expect(
			await complete(
				{ type: "ref/resource", uri: "helm://section/{key}" },
				"key",
				"t",
			),
		).toEqual(["test", "triaged"]);
	});
});

it("only allows exact replays past the normalized post_item URL limit", async () => {
	let legacy = false;
	const backend = fakeBackend({
		"items:post": (args) => {
			if ((args as { replayOnly?: boolean }).replayOnly) {
				if (!legacy) throw new ConvexError({ code: "invalidInput" });
				return { item: ITEM, created: false };
			}
			return { item: ITEM, created: true };
		},
	});
	const prefix = "https://a.com/€";
	const url = prefix + "a".repeat(2048 - new URL(prefix).href.length);
	const post = (url: string) =>
		callTool(backend, "post_item", {
			dedupeKey: "url",
			title: "URL",
			kind: "choice",
			links: [{ label: "link", url }],
		});
	expect((await post(url)).isError).toBeUndefined();
	expect((await post(url + "a")).isError).toBe(true);
	legacy = true;
	expect((await post(url + "a")).structuredContent).toMatchObject({
		created: false,
	});
	const calls = backend.calls.filter((c) => c.name === "items:post");
	expect(
		calls.map((c) => (c.args as { replayOnly?: boolean }).replayOnly),
	).toEqual([undefined, true, true]);
});
