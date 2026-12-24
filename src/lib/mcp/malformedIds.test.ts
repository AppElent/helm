// @vitest-environment node
// APP-1778: a malformed id in a write tool is Helm's refusal, with its code,
// on the real Convex functions; never a logged fault.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	agent,
	clearEnv,
	decision,
	setup,
	setupEnv,
	type T,
} from "../../../test/helm";
import { callTool, READ_WRITE } from "../../../test/mcp";
import type { HelmBackend } from "./tools/define";

beforeEach(setupEnv);
afterEach(() => {
	clearEnv();
	vi.restoreAllMocks();
});

function backend(t: T) {
	return t.withIdentity(agent(READ_WRITE.join(" "))) as unknown as HelmBackend;
}

const MALFORMED = "not-an-id";

it.each([
	["update_item", { itemId: MALFORMED, title: "New" }, "notFound"],
	[
		"attach_thread",
		{
			itemId: MALFORMED,
			requestId: "request",
			thread: { id: "thr_1", url: "t3-thread://v2/env/thr_1" },
			prompt: "Go",
		},
		"notFound",
	],
	[
		"answer_for_user",
		{
			itemId: MALFORMED,
			itemVersion: "2026-12-18T10:00:00.000Z",
			choiceIndex: 0,
			reason: "Fits.",
		},
		"notFound",
	],
	["ack_answer", { answerId: MALFORMED, outcome: "done" }, "notFound"],
	["ack_note", { noteId: MALFORMED }, "notFound"],
	[
		"answer_item",
		{ itemId: MALFORMED, choiceIndex: 0, itemVersion: 1 },
		"notFound",
	],
	["ask_item", { itemId: MALFORMED }, "notFound"],
	[
		"post_item",
		decision({ callback: { connectionId: MALFORMED } }),
		"callbackInvalid",
	],
	[
		"propose_setup",
		{
			key: "setup:malformed",
			title: "Set Helm up",
			change: {
				connections: [],
				routes: [{ op: "disable", routeId: MALFORMED }],
			},
		},
		"invalidInput",
	],
])(
	"%s refuses a malformed id with its code and logs nothing",
	async (name, args, code) => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const result = await callTool(backend(setup()), name, args);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({ error: { code } });
		expect(logged).not.toHaveBeenCalledWith(
			"Helm MCP tool failed",
			expect.anything(),
		);
	},
);
