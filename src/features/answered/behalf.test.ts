import { MESSAGES } from "@helm/core/messages";
import { REVERSE_WINDOW_MS } from "@helm/core/model";
import type { Answer, Item } from "@helm/core/view";
import { describe, expect, it } from "vitest";
import type { BehalfAnswer } from "../../lib/helm/api";
import { behalfScenario, demoState } from "../../lib/helm/seed";
import {
	behalfAgent,
	behalfWhat,
	defaultWaitMs,
	durationText,
	receivingAgent,
	reverseLeftText,
	reversibleRows,
	splitAround,
} from "./behalf";

const nl = MESSAGES.nl;
const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 23, 12);

function scenario() {
	return behalfScenario(demoState(NOW), NOW);
}

function row(id: string): BehalfAnswer {
	const state = scenario();
	const answer = [...state.answers, ...(state.reversedAnswers ?? [])].find(
		(a) => a.id === id,
	) as Answer;
	const item = state.items.find((i) => i.id === answer.itemId) as Item;
	return { answer, item, replacement: null };
}

describe("reversibleRows", () => {
	it("keeps answers inside 24 hours that are not reversed yet", () => {
		const rows = ["ans-beh-units", "ans-beh-copy", "ans-beh-merge"].map(row);
		const sort = row("ans-beh-sort");
		expect(
			reversibleRows([...rows, sort], NOW).map((r) => r.answer.id),
		).toEqual(["ans-beh-units", "ans-beh-copy"]);
	});

	it("drops an answer the moment its 24 hours pass", () => {
		const units = row("ans-beh-units");
		const end = units.answer.at + REVERSE_WINDOW_MS;
		expect(reversibleRows([units], end)).toHaveLength(1);
		expect(reversibleRows([units], end + 1)).toHaveLength(0);
	});
});

describe("words", () => {
	it("writes durations in the app's wait units", () => {
		expect(durationText(47 * MIN, nl.row)).toBe("47 min");
		expect(durationText(3 * HOUR, nl.row)).toMatch(/^3/);
		expect(durationText(-5, nl.row)).toBe(durationText(0, nl.row));
	});

	it("says how long an answer can still be reversed", () => {
		const at = NOW - HOUR;
		expect(reverseLeftText({ at }, NOW, nl.row)).toBe(
			durationText(23 * HOUR, nl.row),
		);
	});

	it("names the delegate, or Helm for a recommendation", () => {
		expect(behalfAgent(row("ans-beh-units").answer, nl)).toBe("Claude HoE");
		expect(behalfAgent(row("ans-beh-copy").answer, nl)).toBe("Helm");
	});

	it("sends the new answer to the asking agent, not the delegate", () => {
		const units = row("ans-beh-units");
		expect(receivingAgent(units.answer, units.item, nl)).toBe(
			units.item.origin.type === "mcp"
				? units.item.origin.client
				: nl.behalf.theAgent,
		);
		const copy = row("ans-beh-copy");
		const expected =
			copy.item.origin.type === "mcp"
				? copy.item.origin.client
				: nl.behalf.theAgent;
		expect(receivingAgent(copy.answer, copy.item, nl)).toBe(expected);
	});

	it("names an item by section and first issue, else by title", () => {
		const units = row("ans-beh-units").item;
		expect(behalfWhat(units, nl)).toBe("Keuzes APP-1388");
		expect(behalfWhat({ ...units, refs: [] }, nl)).toBe(units.title);
	});

	it("measures the wait before the recommendation answered", () => {
		expect(defaultWaitMs({ at: NOW }, { createdAt: NOW - 2 * HOUR })).toBe(
			2 * HOUR,
		);
		expect(defaultWaitMs({ at: NOW }, { createdAt: NOW + 1 })).toBe(0);
	});

	it("splits a message around a placeholder", () => {
		expect(splitAround("{agent} koos {answer} namens jou", "{answer}")).toEqual(
			["{agent} koos ", " namens jou"],
		);
		expect(splitAround("geen", "{answer}")).toEqual(["geen", ""]);
	});
});
