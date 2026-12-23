import type { Answer, Item } from "@helm/core/items";
import { PHONE_MESSAGES } from "@helm/core/messages";
import { describe, expect, it } from "vitest";
import type { BehalfEntry } from "../../data/helm-data";
import {
	a11yMark,
	aroundAnswer,
	behalfGroups,
	behalfSummary,
	behalfVia,
	markText,
	recipientName,
	ruleLine,
	span,
	timeLeft,
	whatLabel,
} from "./behalf-text";

const en = PHONE_MESSAGES.en;
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 23, 12, 0);

function answer(overrides: Partial<Answer> = {}): Answer {
	return {
		id: "an_1",
		itemId: "it_1",
		choice: "Mergen",
		at: NOW - HOUR,
		via: "delegate",
		delegate: { clientId: "ag_1", name: "Claude HoE" },
		item: {
			title: "Sorteren op gang",
			displayId: "APP-1360",
			section: "merge",
			kind: "merge",
			app: "Gather",
			refs: [
				{
					kind: "issue",
					provider: "Linear",
					externalId: "APP-1360",
					url: "https://linear.app/x/issue/APP-1360",
				},
			],
			createdAt: NOW - 5 * HOUR,
		},
		...overrides,
	} as Answer;
}

const entry = (a: Answer): BehalfEntry => ({
	answer: a,
	item: {} as Item,
	replacement: null,
});

describe("the mark and names", () => {
	it("writes the agent or the wait, never colour alone", () => {
		expect(markText(answer(), en)).toBe("on your behalf · Claude HoE");
		expect(
			markText(answer({ via: "default", delegate: undefined, at: NOW }), en),
		).toBe("recommendation after 5h");
	});

	it("sends a reversal to the delegate, else the asker, else the agent", () => {
		expect(recipientName(answer(), "Codex", en)).toBe("Claude HoE");
		expect(recipientName({ delegate: undefined }, "Codex", en)).toBe("Codex");
		expect(recipientName({ delegate: undefined }, undefined, en)).toBe(
			"the agent",
		);
	});

	it("treats an answer with a delegate and no via as a delegate answer", () => {
		expect(behalfVia(answer({ via: undefined }))).toBe("delegate");
		expect(behalfVia(answer({ via: undefined, delegate: undefined }))).toBe(
			undefined,
		);
	});

	it("names the section and issue in the quiet row", () => {
		expect(whatLabel(answer(), en)).toBe(`${en.sections.merge} APP-1360`);
		expect(
			whatLabel(answer({ item: { ...answer().item, refs: [] } }), en),
		).toBe("Sorteren op gang");
	});

	it("writes durations as the inbox does", () => {
		expect(span(90 * 60_000, en)).toBe("1h");
		expect(span(-5, en)).toBe(span(0, en));
	});
});

describe("counting by the device clock (N1, N2)", () => {
	const open = answer({ id: "a", at: NOW - HOUR });
	const newer = answer({ id: "b", at: NOW - 10 * 60_000 });
	const old = answer({ id: "c", at: NOW - 25 * HOUR });
	const reversed = answer({ id: "d", at: NOW - 2 * HOUR, reversed: true });
	const entries = [open, newer, old, reversed].map(entry);

	it("counts only what can still be reversed, newest first", () => {
		const summary = behalfSummary(entries, NOW);
		expect(summary.count).toBe(2);
		expect(summary.latest?.answer.id).toBe("b");
		// An hour later the first one has left the 24 hours too.
		expect(behalfSummary(entries, NOW + 23.5 * HOUR).count).toBe(1);
		expect(behalfSummary([entry(old)], NOW).latest).toBeUndefined();
	});

	it("groups reversible answers apart from reversed ones", () => {
		const groups = behalfGroups(entries, NOW);
		expect(groups.open.map((e) => e.answer.id)).toEqual(["b", "a"]);
		expect(groups.reversed.map((e) => e.answer.id)).toEqual(["d"]);
	});

	it("has time left only inside the window", () => {
		expect(timeLeft(open, NOW)).toBe(23 * HOUR);
		expect(timeLeft(old, NOW)).toBeNull();
		expect(timeLeft(reversed, NOW)).toBeNull();
	});
});

describe("sentences", () => {
	it("reads the mark and the answer as one sentence", () => {
		const when = () => "24 Dec 11:00";
		expect(a11yMark(answer(), NOW, when, en)).toBe(
			"Answered on your behalf by Claude HoE, Mergen, you can reverse until 24 Dec 11:00.",
		);
		expect(a11yMark(answer({ at: NOW - 30 * HOUR }), NOW, when, en)).toBe(
			"Answered on your behalf by Claude HoE, Mergen.",
		);
		expect(
			a11yMark(answer({ delegate: undefined, via: "default" }), NOW, when, en),
		).toContain("by Helm");
	});

	it("drops the rule part for a deleted rule", () => {
		expect(
			ruleLine(en.behalf.meta, { when: "1 Dec" }, "HoE", "rule deleted"),
		).toBe("1 Dec · rule HoE");
		expect(
			ruleLine(
				en.behalf.afterWait,
				{ when: "1 Dec", wait: "4h" },
				undefined,
				"rule deleted",
			),
		).toBe("1 Dec, after 4h without an answer · rule deleted");
	});

	it("splits a sentence around the answer for the bold part", () => {
		expect(aroundAnswer(en.behalf.byAgent, { agent: "Claude" })).toEqual([
			"Claude chose ",
			" on your behalf",
		]);
	});
});
