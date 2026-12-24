import type { Item } from "@helm/core/items";
import { describe, expect, it } from "vitest";
import {
	commitAll,
	confirmationStale,
	droppedOnCommit,
	isDue,
	queueAnswer,
	queueReverse,
	resume,
	reverseInput,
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
	version: 42,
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

	it("keeps an older signature while the window from the accepted one runs", () => {
		const signed = queueAnswer(item, 0, undefined, 0, "k", {
			installationId: "i",
			signedAt: 60_000,
			signature: "s",
		});
		// The server accepted a signature at 1:00; this one, also from 1:00, waited offline.
		expect(confirmationStale(signed, 5 * 60_000, 60_000)).toBe(false);
		expect(confirmationStale(signed, 6 * 60_000, 60_000)).toBe(true);
		// Signed well before the accepted one: the server would refuse it.
		expect(confirmationStale(signed, 5 * 60_000, 4 * 60_000)).toBe(true);
	});

	it("always signs a merge or release answer", () => {
		const unsigned = queueAnswer(item, 0, undefined, 0, "k");
		expect(confirmationStale(unsigned, 0, 0)).toBe(true);
		const choice = queueAnswer(
			{ ...item, section: "choice" },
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
			choiceIndex: 0,
			itemVersion: 42,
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

	it("commits every answer in its window at once when the app leaves", () => {
		const waiting = queueAnswer(item, 0, undefined, 1_000, "a");
		const noting = { ...queueAnswer(item, 1, "x", 1_000, "b"), paused: true };
		const sending = {
			...queueAnswer(item, 0, undefined, 0, "c"),
			phase: "sending" as const,
		};
		const failed = {
			...queueAnswer(item, 0, undefined, 0, "d"),
			phase: "failed" as const,
		};
		const committed = commitAll([waiting, noting, sending, failed], 1_000);
		expect(
			committed.slice(0, 2).map((entry) => isDue(entry, 1_001, true)),
		).toEqual([true, true]);
		expect(committed[1]?.input.note).toBe("x");
		expect(committed.slice(2)).toEqual([sending, failed]);
		// Offline, they keep waiting until the phone is back online.
		expect(committed.some((entry) => isDue(entry, 1_001, false))).toBe(false);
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

function reversal(entry: ReturnType<typeof queueReverse>) {
	const { reverse } = entry;
	if (!reverse) throw new Error("Not a reversal");
	return { ...entry, reverse };
}

describe("queueReverse (APP-1623)", () => {
	const answer = {
		id: "an_1",
		itemId: item.id,
		item: { ...item, version: 7 },
	};

	it("queues a choice with the head and asks for Face ID on a merge", () => {
		const entry = queueReverse(answer, 1, " toch niet ", "Claude", 1_000, "q1");
		expect(entry).toMatchObject({
			choice: "Niet nu",
			confirms: true,
			deadline: 1_000 + UNDO_MS,
			reverse: { answerId: "an_1", agent: "Claude", later: false },
		});
		expect(reverseInput(reversal(entry))).toEqual({
			answerId: "an_1",
			itemId: item.id,
			itemVersion: 7,
			note: "toch niet",
			choiceIndex: 1,
			headSha: "abc1234",
			confirmation: undefined,
		});
	});

	it("sends later without a choice, head or Face ID", () => {
		const entry = queueReverse(answer, "later", "", "Claude", 0, "q2");
		expect(entry.confirms).toBe(false);
		expect(entry.choice).toBe(item.title);
		expect(reverseInput(reversal(entry))).toEqual({
			answerId: "an_1",
			itemId: item.id,
			itemVersion: 7,
			note: undefined,
			later: true,
		});
	});

	it("drops a reversal in its undo window instead of sending it early", () => {
		const reversing = queueReverse(
			answer,
			"later",
			undefined,
			"Claude",
			0,
			"q4",
		);
		const waiting = queueAnswer(item, 0, undefined, 0, "q5");
		const committed = commitAll([reversing, waiting], UNDO_MS - 1);
		expect(committed.map((entry) => entry.key)).toEqual(["q5"]);
		expect(isDue(committed[0] as typeof waiting, 1, true)).toBe(true);
		// Paused for a note: its window has not run out either.
		expect(commitAll([{ ...reversing, paused: true }], UNDO_MS)).toEqual([]);
	});

	it("names the reversals a commit drops, and only those", () => {
		const reversing = queueReverse(answer, 1, "x", "Claude", 0, "q7");
		const waiting = queueAnswer(item, 0, undefined, 0, "q8");
		expect(
			droppedOnCommit([reversing, waiting], UNDO_MS - 1).map((e) => e.key),
		).toEqual(["q7"]);
		expect(droppedOnCommit([reversing, waiting], UNDO_MS + 1)).toEqual([]);
	});

	it("sends no note with Decide later", () => {
		const later = queueReverse(answer, "later", "x", "Claude", 0, "q9");
		expect(later.input.note).toBeUndefined();
	});

	it("keeps a reversal whose window ended while offline, due", () => {
		const reversing = queueReverse(
			answer,
			"later",
			undefined,
			"Claude",
			0,
			"q6",
		);
		const [kept] = commitAll([reversing], UNDO_MS + 1);
		expect(kept?.key).toBe("q6");
		expect(isDue(kept as typeof reversing, UNDO_MS + 1, false)).toBe(false);
		expect(isDue(kept as typeof reversing, UNDO_MS + 1, true)).toBe(true);
	});

	it("refuses an option the item does not have", () => {
		expect(() =>
			queueReverse(answer, 5, undefined, "Claude", 0, "q3"),
		).toThrow();
	});
});
