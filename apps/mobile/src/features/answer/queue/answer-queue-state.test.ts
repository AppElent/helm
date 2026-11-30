import type { Item } from "@helm/core/items";
import { describe, expect, it } from "vitest";
import {
	confirmationStale,
	isDue,
	queueAnswer,
	resume,
	secondsLeft,
	UNDO_MS,
	withNote,
} from "./answer-queue-state";

const item: Item = {
	id: "it_1",
	displayId: "APP-1",
	section: "merge",
	kind: "merge",
	title: "Merge it",
	options: [{ label: "Mergen" }, { label: "Niet nu" }],
	recommended: 0,
	refs: [
		{
			kind: "issue",
			provider: "Linear",
			externalId: "APP-1",
			url: "https://x",
		},
		{
			kind: "pr",
			provider: "GitHub",
			externalId: "1",
			url: "https://y",
			headSha: "abc1234",
		},
	],
	blocksWork: false,
	status: "open",
	createdAt: 0,
	origin: { type: "mcp", client: "T3" },
};

describe("answer queue", () => {
	it("needs a new signature once the old one is past the server's skew", () => {
		const signed = queueAnswer(item, 0, undefined, 0, "k", {
			installationId: "i",
			signedAt: 0,
			signature: "s",
		});
		expect(confirmationStale(signed, 2 * 60_000, null)).toBe(false);
		expect(confirmationStale(signed, 2 * 60_000 + 1, null)).toBe(true);
	});

	it("signs an unsigned merge once the confirmation it relied on ran out", () => {
		const unsigned = queueAnswer(item, 0, undefined, 0, "k");
		expect(confirmationStale(unsigned, 4 * 60_000, 0)).toBe(false);
		expect(confirmationStale(unsigned, 5 * 60_000, 0)).toBe(true);
		const choice = queueAnswer(
			{ ...item, section: "decisions" },
			0,
			undefined,
			0,
			"k",
		);
		expect(confirmationStale(choice, 60 * 60_000, null)).toBe(false);
	});

	it("pins the head SHA the user saw and trims the note", () => {
		const entry = queueAnswer(item, 0, "  ok  ", 1_000, "k");
		expect(entry.input).toEqual({
			itemId: "it_1",
			choice: "Mergen",
			note: "ok",
			headSha: "abc1234",
			confirmation: undefined,
		});
		expect(entry.confirms).toBe(true);
		expect(entry.deadline).toBe(1_000 + UNDO_MS);
	});

	it("drops an empty note", () => {
		expect(queueAnswer(item, 1, "   ", 0, "k").input.note).toBeUndefined();
	});

	it("commits only after the window, online and not paused", () => {
		const entry = queueAnswer(item, 0, undefined, 0, "k");
		expect(isDue(entry, UNDO_MS - 1, true)).toBe(false);
		expect(isDue(entry, UNDO_MS, true)).toBe(true);
		expect(isDue(entry, UNDO_MS, false)).toBe(false);
		expect(isDue({ ...entry, paused: true }, UNDO_MS, true)).toBe(false);
		expect(isDue({ ...entry, phase: "failed" }, UNDO_MS, true)).toBe(false);
	});

	it("counts down in whole seconds", () => {
		const entry = queueAnswer(item, 0, undefined, 0, "k");
		expect(secondsLeft(entry, 0)).toBe(5);
		expect(secondsLeft(entry, 4_100)).toBe(1);
		expect(secondsLeft(entry, 9_000)).toBe(0);
	});

	it("keeps at least two seconds after the note prompt", () => {
		const entry = withNote(
			{ ...queueAnswer(item, 0, undefined, 0, "k"), paused: true },
			" later ",
		);
		expect(entry.input.note).toBe("later");
		expect(resume(entry, 10_000, 500).deadline).toBe(12_000);
		expect(resume(entry, 10_000, 3_000).deadline).toBe(13_000);
	});

	it("rejects an option the item does not have", () => {
		expect(() => queueAnswer(item, 5, undefined, 0, "k")).toThrow();
	});
});
