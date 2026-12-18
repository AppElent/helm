import { describe, expect, it, vi } from "vitest";
import {
	appOf,
	Calls,
	callKeyOf,
	decisionOf,
	dedupeKeyOf,
	folderOf,
	itemStateOf,
	MAX_BODY,
	mcpJson,
	pollDelaySeconds,
	promptOf,
	staysInTerminal,
	type Wait,
	waitForAnswer,
} from "./claude-code/hooks/core.ts";

describe("promptOf", () => {
	it("keeps the question tool and Helm's own tools in the terminal", () => {
		expect(staysInTerminal("AskUserQuestion")).toBe(true);
		expect(staysInTerminal("mcp__helm__post_item")).toBe(true);
		expect(staysInTerminal("mcp__plugin_helm_helm__get_item")).toBe(true);
		expect(staysInTerminal("mcp__linear__save_issue")).toBe(false);
		// Helm added under another name, through the plugin's `server` option.
		expect(staysInTerminal("mcp__claude_ai_Helm__get_item")).toBe(false);
		expect(
			staysInTerminal("mcp__claude_ai_Helm__get_item", "claude.ai Helm"),
		).toBe(true);
		expect(promptOf("AskUserQuestion", { questions: [] })).toEqual({
			type: "skip",
		});
	});

	it("asks a plan review for ExitPlanMode", () => {
		expect(promptOf("ExitPlanMode", { plan: "# Plan\n\n1. Do it" })).toEqual({
			type: "ask",
			prompt: { kind: "plan", body: "# Plan\n\n1. Do it" },
		});
		expect(promptOf("ExitPlanMode", { plan: "  " })).toEqual({ type: "skip" });
	});

	it("asks a permission with the command, the URL or the input", () => {
		expect(promptOf("Bash", { command: "git push", description: "x" })).toEqual(
			{
				type: "ask",
				prompt: { kind: "permission", tool: "Bash", body: "git push" },
			},
		);
		expect(promptOf("WebFetch", { url: "https://a.example" })).toMatchObject({
			prompt: { body: "https://a.example" },
		});
		expect(promptOf("Write", { file_path: "/a" })).toMatchObject({
			prompt: { body: '{\n  "file_path": "/a"\n}' },
		});
	});

	it("leaves a prompt over Helm's limit in the terminal (3A)", () => {
		const long = "x".repeat(MAX_BODY + 1);
		expect(promptOf("Bash", { command: long })).toEqual({ type: "tooLong" });
		expect(promptOf("ExitPlanMode", { plan: long })).toEqual({
			type: "tooLong",
		});
		expect(promptOf("Bash", { command: "x".repeat(MAX_BODY) }).type).toBe(
			"ask",
		);
		// Helm makes each `# ` heading a `## `: a plan just under the limit
		// with headings would not fit there.
		const headed = `# A\n${"x".repeat(MAX_BODY - 4)}`;
		expect(headed.length).toBe(MAX_BODY);
		expect(promptOf("ExitPlanMode", { plan: headed })).toEqual({
			type: "tooLong",
		});
	});
});

describe("decisionOf", () => {
	const input = { plan: "# Plan" };

	it("allows a plan with its own input, which leaves plan mode", () => {
		expect(decisionOf("plan", { choiceIndex: 0 }, input, "nl")).toEqual({
			behavior: "allow",
			updatedInput: input,
		});
	});

	it("denies a plan with the note for a change or a question", () => {
		expect(
			decisionOf("plan", { choiceIndex: 1, comment: "Kleiner" }, input, "nl"),
		).toEqual({
			behavior: "deny",
			message: "The user wants the plan changed (answered in Helm): Kleiner",
		});
		expect(
			decisionOf("plan", { choiceIndex: 2, comment: "Waarom?" }, input, "nl")
				.behavior,
		).toBe("deny");
	});

	it("allows or denies a permission, the note as the reason", () => {
		expect(decisionOf("permission", { choiceIndex: 0 }, {}, "nl")).toEqual({
			behavior: "allow",
		});
		expect(
			decisionOf(
				"permission",
				{ choiceIndex: 1, comment: " Niet nu " },
				{},
				"en",
			),
		).toEqual({ behavior: "deny", message: "Niet nu" });
		expect(decisionOf("permission", { choiceIndex: 1 }, {}, "en")).toEqual({
			behavior: "deny",
			message: "Denied in Helm.",
		});
	});
});

describe("itemStateOf", () => {
	it("reads get_item: answered, open or closed", () => {
		expect(
			itemStateOf({
				item: { status: "open" },
				answer: { id: "a1", choice: "Toestaan", choiceIndex: 0 },
			}),
		).toEqual({
			type: "answered",
			answer: { id: "a1", choice: "Toestaan", choiceIndex: 0 },
		});
		expect(itemStateOf({ item: { status: "open" }, answer: null })).toEqual({
			type: "open",
		});
		expect(itemStateOf({ item: { status: "resolved" }, answer: null })).toEqual(
			{ type: "closed" },
		);
	});
});

describe("pollDelaySeconds", () => {
	it("looks every 2 seconds, then slower, never past 15", () => {
		expect(pollDelaySeconds(0)).toBe(2);
		expect(pollDelaySeconds(14)).toBe(2);
		expect(pollDelaySeconds(19)).toBe(4);
		expect(pollDelaySeconds(10_000)).toBe(15);
	});
});

describe("names", () => {
	it("builds the dedupe key, the app and the folder", () => {
		expect(dedupeKeyOf("s1", "r1")).toBe("claude:s1:r1");
		expect(appOf("/Users/a/Developer/helm/")).toBe("helm");
		expect(folderOf("/Users/a/Developer/helm", "/Users/a")).toBe(
			"~/Developer/helm",
		);
		expect(folderOf("/srv/helm", "/Users/a")).toBe("/srv/helm");
	});
});

describe("Calls", () => {
	it("matches a prompt to its running call, ignoring the call's own keys", () => {
		expect(
			callKeyOf("Bash", {
				tool: "Bash",
				tool_use_id: "t1",
				description: "d",
				command: "ls",
			}),
		).toBe(callKeyOf("Bash", { command: "ls", description: "d" }));
		const calls = new Calls();
		const other = calls.start("Bash", { tool: "Bash", command: "pwd" });
		const id = calls.start("Bash", { tool: "Bash", command: "ls" });
		expect(calls.find("Bash", { command: "ls" })).toBe(id);
		expect(calls.isWaiting(id)).toBe(true);
		calls.end(id);
		expect(calls.isWaiting(id)).toBe(false);
		// The only running call of the tool, when the input differs.
		expect(calls.find("Bash", { command: "ls -a" })).toBe(other);
		calls.start("Bash", { command: "date" });
		expect(calls.find("Bash", { command: "ls -a" })).toBeUndefined();
		expect(calls.isWaiting(undefined)).toBe(false);
	});

	it("settles a prompt once its call runs, not when the call ends", () => {
		const calls = new Calls();
		const id = calls.start("Bash", { tool_use_id: "t1", command: "pnpm test" });
		expect(calls.isWaiting(id)).toBe(true);
		calls.allow("Bash", { tool_use_id: "t1", command: "pnpm test" });
		expect(calls.isWaiting(id)).toBe(false);
		// An allowed call is no longer one a prompt can be about.
		expect(calls.find("Bash", { command: "pnpm test" })).toBeUndefined();
		// Without an id, the waiting call with the same arguments.
		const two = calls.start("Bash", { command: "ls" });
		calls.allow("Bash", { command: "ls" });
		expect(calls.isWaiting(two)).toBe(false);
	});
});

/** A Helm stand-in: `get_item` answers from `looks`, one per look. */
function helmWith(looks: unknown[], fail: Record<string, Error> = {}) {
	const calls: [string, Record<string, unknown>][] = [];
	const call = vi.fn(async (tool: string, args: Record<string, unknown>) => {
		calls.push([tool, args]);
		if (fail[tool]) throw fail[tool];
		if (tool === "get_item") {
			const next = looks.shift();
			if (next instanceof Error) throw next;
			return next;
		}
		return {};
	});
	return { call, calls };
}

const OPEN = { item: { status: "open" } };
const ANSWERED = {
	item: { status: "answered" },
	answer: { id: "a1", choice: "Weigeren", choiceIndex: 1 },
};

function waitOf(overrides: Partial<Wait> & Pick<Wait, "call">): Wait {
	return {
		itemId: "i1",
		sleep: async () => undefined,
		settled: () => false,
		aborted: () => false,
		later: (run) => run(),
		debug: () => undefined,
		closed: () => undefined,
		...overrides,
	};
}

describe("waitForAnswer", () => {
	it("returns Helm's answer, and looks again after a failed look", async () => {
		const helm = helmWith([new Error("offline"), OPEN, ANSWERED]);
		const closed = vi.fn();
		await expect(
			waitForAnswer(waitOf({ call: helm.call, closed })),
		).resolves.toEqual({
			type: "answered",
			answer: { id: "a1", choice: "Weigeren", choiceIndex: 1 },
		});
		expect(closed).toHaveBeenCalledOnce();
	});

	it("ignores an answer read after the terminal settled, and closes Helm's copy", async () => {
		let settled = false;
		const helm = helmWith([ANSWERED]);
		const call = vi.fn(async (tool: string, args: Record<string, unknown>) => {
			const result = await helm.call(tool, args);
			if (tool === "get_item") settled = true;
			return result;
		});
		await expect(
			waitForAnswer(waitOf({ call, settled: () => settled })),
		).resolves.toEqual({ type: "settled" });
		expect(helm.calls.map(([tool]) => tool)).toContain("resolve_item");
	});

	it("acks a Helm answer that came after the terminal as failed", async () => {
		const helm = helmWith([ANSWERED], {
			resolve_item: new Error("itemClosed"),
		});
		await waitForAnswer(waitOf({ call: helm.call, settled: () => true }));
		expect(helm.calls.at(-1)).toEqual([
			"ack_answer",
			{
				answerId: "a1",
				outcome: "failed",
				result: "The terminal answered first.",
			},
		]);
	});

	it("tidies Helm later after a terminal No, and keeps the item when Helm is down", async () => {
		const helm = helmWith([OPEN], { resolve_item: new Error("offline") });
		const later = vi.fn();
		const closed = vi.fn();
		await waitForAnswer(
			waitOf({
				call: helm.call,
				settled: () => true,
				aborted: () => true,
				later,
				closed,
			}),
		);
		expect(helm.calls).toEqual([]);
		later.mock.calls[0]?.[0]();
		await vi.waitFor(() =>
			expect(helm.calls.map(([tool]) => tool)).toEqual([
				"resolve_item",
				"get_item",
			]),
		);
		expect(closed).not.toHaveBeenCalled();
	});

	it("ends when it cannot wait, instead of looking without pause", async () => {
		const helm = helmWith([OPEN, OPEN]);
		await expect(
			waitForAnswer(
				waitOf({
					call: helm.call,
					sleep: async () => {
						throw new Error("no sleep");
					},
				}),
			),
		).rejects.toThrow("no sleep");
		expect(helm.calls).toEqual([]);
	});
});

describe("mcpJson", () => {
	it("reads structured content, else JSON text, and throws on an error", () => {
		expect(mcpJson({ structuredContent: { a: 1 } })).toEqual({ a: 1 });
		expect(mcpJson({ content: [{ type: "text", text: '{"b":2}' }] })).toEqual({
			b: 2,
		});
		expect(() =>
			mcpJson({ isError: true, content: [{ type: "text", text: "nope" }] }),
		).toThrow("nope");
	});
});
