import { describe, expect, it } from "vitest";
import { applyFilters, type FilterFacts, NO_FILTERS } from "./filters.ts";
import { fmt, plural } from "./i18n.ts";
import {
	answerState,
	buildNowGroups,
	displayOrder,
	groupAnswersByDay,
	headMoved,
	type InboxRow,
	issueInNow,
	needsRecentSignIn,
	oneTapOptions,
	rowApp,
	rowCreatedAt,
	rowSection,
	waitGroup,
	waitParts,
	waitTemplate,
} from "./inbox.ts";
import { MESSAGES } from "./messages.ts";
import type { Answer, Item, TriageIssue } from "./view.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 30, 12);

function makeItem(over: Partial<Item> = {}): Item {
	return {
		id: "i1",
		origin: { type: "mcp", client: "T3 Code" },
		section: "merge",
		kind: "merge",
		title: "Herinneringen bij afspraken",
		app: "Gather",
		options: [
			{ id: "merge", label: "Mergen" },
			{ id: "later", label: "Niet nu" },
		],
		recommended: "merge",
		links: [],
		refs: [
			{
				kind: "issue",
				provider: "linear",
				externalId: "APP-333",
				url: "https://linear.app",
			},
			{
				kind: "pr",
				provider: "github",
				externalId: "711",
				url: "https://github.com",
				headSha: "eba57b54",
			},
		],
		hasCallback: false,
		blocksWork: false,
		status: "open",
		createdAt: NOW - 26 * HOUR,
		...over,
	};
}

const row = (item: Item): InboxRow => ({ type: "item", id: item.id, item });

describe("wait", () => {
	it("groups by age: last 48 hours, this week, older than a week", () => {
		expect(waitGroup(NOW - 47 * HOUR, NOW)).toBe("recent");
		expect(waitGroup(NOW - 48 * HOUR, NOW)).toBe("week");
		expect(waitGroup(NOW - 7 * 24 * HOUR, NOW)).toBe("week");
		expect(waitGroup(NOW - 7 * 24 * HOUR - 1, NOW)).toBe("older");
	});

	it("steps from under a minute to minutes, hours and days (APP-1973)", () => {
		const MIN = 60_000;
		const at = (age: number) => {
			const { value, unit } = waitParts(NOW - age, NOW);
			return { value, unit };
		};
		expect(at(0)).toEqual({ value: 0, unit: "now" });
		expect(at(59 * 1000)).toEqual({ value: 0, unit: "now" });
		expect(at(3 * MIN)).toEqual({ value: 3, unit: "m" });
		expect(at(59 * MIN)).toEqual({ value: 59, unit: "m" });
		expect(at(HOUR)).toEqual({ value: 1, unit: "h" });
		expect(at(47 * HOUR)).toEqual({ value: 47, unit: "h" });
		expect(at(48 * HOUR)).toEqual({ value: 2, unit: "d" });
		expect(at(-HOUR)).toEqual({ value: 0, unit: "now" });
	});

	it("writes each step with its template in both languages", () => {
		const text = (age: number, locale: "nl" | "en") =>
			fmt(waitTemplate(waitParts(NOW - age, NOW).unit, MESSAGES[locale].row), {
				value: waitParts(NOW - age, NOW).value,
			});
		expect(text(30 * 1000, "nl")).toBe("<1 min");
		expect(text(3 * 60_000, "nl")).toBe("3 min");
		expect(text(3 * 60_000, "en")).toBe("3 min");
		expect(text(26 * HOUR, "nl")).toBe("26u");
		expect(text(26 * HOUR, "en")).toBe("26h");
		expect(text(10 * 24 * HOUR, "nl")).toBe("10d");
	});

	it("shows hours under 48 hours and days after, red past a week", () => {
		expect(waitParts(NOW - 26 * HOUR, NOW)).toEqual({
			value: 26,
			unit: "h",
			overdue: false,
		});
		expect(waitParts(NOW - 10 * 24 * HOUR, NOW)).toEqual({
			value: 10,
			unit: "d",
			overdue: true,
		});
	});
});

describe("oneTapOptions", () => {
	it("offers the recommendation and a short second option", () => {
		const options = oneTapOptions(makeItem());
		expect(options?.primary.label).toBe("Mergen");
		expect(options?.secondary?.label).toBe("Niet nu");
	});

	it("opens the item for Design, Uitrollen and Met de hand", () => {
		expect(
			oneTapOptions(makeItem({ section: "design", kind: "design" })),
		).toBeNull();
		expect(
			oneTapOptions(makeItem({ section: "release", kind: "release" })),
		).toBeNull();
		expect(
			oneTapOptions(makeItem({ section: "hands", kind: "hands" })),
		).toBeNull();
	});

	it("opens a setup proposal and a weekly rule suggestion", () => {
		expect(oneTapOptions(makeItem({ kind: "setup" }))).toBeNull();
		expect(
			oneTapOptions(makeItem({ section: "choice", kind: "ruleReview" })),
		).toBeNull();
	});

	it("opens the item when there is no recommendation", () => {
		expect(oneTapOptions(makeItem({ recommended: undefined }))).toBeNull();
	});

	it("switches the merge button to View when the head moved", () => {
		const pr = { ci: "passing" as const, mergeable: true, head: "9c1e0a2" };
		expect(headMoved(makeItem(), pr)).toBe(true);
		expect(oneTapOptions(makeItem(), pr)).toBeNull();
		expect(
			oneTapOptions(makeItem(), { ...pr, head: "eba57b54" })?.primary.id,
		).toBe("merge");
	});
});

describe("displayOrder", () => {
	const rows = [
		row(makeItem({ id: "a", app: "Foundry", createdAt: NOW - 5 * HOUR })),
		row(makeItem({ id: "b", app: "Gather", createdAt: NOW - 4 * HOUR })),
		row(makeItem({ id: "c", app: "Foundry", createdAt: NOW - 3 * HOUR })),
	];

	it("unfolds a stack where the inbox shows it", () => {
		expect(displayOrder(rows, NOW, true).map((r) => r.id)).toEqual([
			"a",
			"c",
			"b",
		]);
	});

	// APP-1989: K/J and "n van m" walk what Beslissen renders: wait groups
	// oldest first, then each group's entries, a folded stack in stack order.
	it("walks wait groups, then entries, matching buildNowGroups", () => {
		const mixed = [
			row(makeItem({ id: "r1", app: "Gather", createdAt: NOW - HOUR })),
			row(makeItem({ id: "w1", app: "Foundry", createdAt: NOW - 3 * DAY })),
			row(makeItem({ id: "o1", app: "Gather", createdAt: NOW - 9 * DAY })),
			row(makeItem({ id: "w2", app: "Gather", createdAt: NOW - 4 * DAY })),
			row(makeItem({ id: "w3", app: "Foundry", createdAt: NOW - 2 * DAY })),
			row(makeItem({ id: "r2", app: "Foundry", createdAt: NOW - 2 * HOUR })),
		];
		const rendered = buildNowGroups(mixed, NOW).flatMap((group) =>
			group.entries.flatMap((entry) =>
				"type" in entry && entry.type === "stack" ? entry.rows : [entry],
			),
		);
		const order = displayOrder(mixed, NOW, true).map((r) => r.id);
		expect(order).toEqual(rendered.map((r) => r.id));
		// Older, then the week (Gather w2, Foundry stack w1+w3), then recent.
		expect(order).toEqual(["o1", "w2", "w1", "w3", "r2", "r1"]);
	});

	it("follows the filtered rows the list shows", () => {
		const mixed = [
			row(makeItem({ id: "a", app: "Foundry", createdAt: NOW - 5 * HOUR })),
			row(makeItem({ id: "b", app: "Gather", createdAt: NOW - 4 * HOUR })),
			row(makeItem({ id: "c", app: "Foundry", createdAt: NOW - 3 * HOUR })),
			row(makeItem({ id: "d", app: "Gather", createdAt: NOW - 2 * HOUR })),
		];
		const facts = (r: InboxRow): FilterFacts => ({
			section: rowSection(r),
			blocksWork: false,
			createdAt: rowCreatedAt(r),
			app: rowApp(r),
			text: [],
		});
		const shown = applyFilters(
			mixed,
			facts,
			{ ...NO_FILTERS, apps: ["Gather"] },
			"",
			NOW,
		);
		expect(displayOrder(shown, NOW, true).map((r) => r.id)).toEqual(["b", "d"]);
	});

	it("lists a section oldest first", () => {
		expect(displayOrder(rows, NOW, false).map((r) => r.id)).toEqual([
			"a",
			"b",
			"c",
		]);
	});
});

describe("buildNowGroups", () => {
	it("sorts oldest first and hides empty groups", () => {
		const groups = buildNowGroups(
			[
				row(makeItem({ id: "a", app: "A", createdAt: NOW - HOUR })),
				row(makeItem({ id: "b", app: "B", createdAt: NOW - 10 * 24 * HOUR })),
			],
			NOW,
		);
		expect(groups.map((g) => g.key)).toEqual(["older", "recent"]);
	});

	it("stacks two or more items of one section and app in one group", () => {
		const groups = buildNowGroups(
			[
				row(makeItem({ id: "a", createdAt: NOW - 26 * HOUR })),
				row(
					makeItem({ id: "b", createdAt: NOW - 25 * HOUR, blocksWork: true }),
				),
				row(makeItem({ id: "c", app: "Foundry" })),
			],
			NOW,
		);
		const [recent] = groups;
		expect(recent?.count).toBe(3);
		const stack = recent?.entries[0];
		expect(stack?.type).toBe("stack");
		if (stack?.type !== "stack") return;
		expect(stack.rows.map((r) => r.id)).toEqual(["a", "b"]);
		expect(stack.wait).toEqual({ unit: "h", min: 25, max: 26 });
		expect(stack.recommendedLabel).toBe("Mergen");
		expect(stack.blocking).toBe(1);
		expect(recent?.entries[1]).toMatchObject({ type: "item", id: "c" });
	});

	it("shows a fresh stack's wait in minutes, never 0h", () => {
		const groups = buildNowGroups(
			[
				row(makeItem({ id: "a", createdAt: NOW - 40 * MINUTE })),
				row(makeItem({ id: "b", createdAt: NOW - 5 * MINUTE })),
			],
			NOW,
		);
		const stack = groups[0]?.entries[0];
		if (stack?.type !== "stack") throw new Error("expected a stack");
		expect(stack.wait).toEqual({ unit: "m", min: 5, max: 40 });
	});

	it("shows a stack older than 48 hours in days", () => {
		const groups = buildNowGroups(
			[
				row(makeItem({ id: "a", createdAt: NOW - 6 * DAY - HOUR })),
				row(makeItem({ id: "b", createdAt: NOW - 50 * HOUR })),
			],
			NOW,
		);
		const stack = groups[0]?.entries[0];
		if (stack?.type !== "stack") throw new Error("expected a stack");
		expect(stack.wait).toEqual({ unit: "d", min: 2, max: 6 });
	});

	it("does not stack a single item", () => {
		const groups = buildNowGroups([row(makeItem())], NOW);
		expect(groups[0]?.entries[0]?.type).toBe("item");
	});
});

describe("Nu and Triaged", () => {
	const issue: TriageIssue = {
		id: "t1",
		provider: "linear",
		externalId: "APP-832",
		url: "https://linear.app",
		title: "Arcade 2FA",
		reason: "",
		scope: "triaged",
		waitsOnUser: false,
		createdAt: NOW,
	};

	it("keeps only explicit questions in Decisions", () => {
		expect(issueInNow({ ...issue, scope: "new" })).toBe(false);
		expect(issueInNow(issue)).toBe(false);
		expect(issueInNow({ ...issue, unsure: "riskVsPriority" })).toBe(true);
	});
});

describe("sections", () => {
	it("asks a recent sign-in for merge and release only", () => {
		expect(needsRecentSignIn("merge")).toBe(true);
		expect(needsRecentSignIn("release")).toBe(true);
		expect(needsRecentSignIn("choice")).toBe(false);
	});
});

describe("answers", () => {
	const base: Answer = {
		id: "a1",
		itemId: "i1",
		item: makeItem(),
		choice: "Mergen",
		choiceIndex: 0,
		at: NOW,
		deliveries: [],
	};
	const delivery = (state: "pending" | "done" | "failed") => ({
		id: state,
		action: "issue.comment" as const,
		provider: "linear" as const,
		target: "Linear",
		state,
		at: NOW,
	});

	it("is done when every delivery is done, failed when any failed", () => {
		expect(answerState({ ...base, deliveries: [delivery("done")] })).toBe(
			"done",
		);
		expect(
			answerState({
				...base,
				deliveries: [delivery("done"), delivery("pending")],
			}),
		).toBe("pending");
		expect(
			answerState({
				...base,
				deliveries: [delivery("done"), delivery("failed")],
			}),
		).toBe("failed");
	});

	it("counts an MCP pickup as done when there is no route", () => {
		expect(answerState(base)).toBe("pending");
		expect(answerState({ ...base, pulledViaMcpAt: NOW })).toBe("done");
	});

	it("is done without deliveries in Nieuw and Triaged (fields directly)", () => {
		for (const section of ["new", "triaged"] as const) {
			const answer = { ...base, item: { ...base.item, section } };
			expect(answerState(answer)).toBe("done");
			expect(answerState({ ...answer, deliveries: [delivery("failed")] })).toBe(
				"failed",
			);
			expect(
				answerState({ ...answer, deliveries: [delivery("pending")] }),
			).toBe("pending");
		}
	});

	it("still fails on a failed delivery after an MCP pickup", () => {
		expect(
			answerState({
				...base,
				pulledViaMcpAt: NOW,
				deliveries: [delivery("failed")],
			}),
		).toBe("failed");
	});

	it("groups by day, newest first", () => {
		const groups = groupAnswersByDay(
			[
				{ ...base, id: "old", at: NOW - 30 * HOUR },
				{ ...base, id: "new", at: NOW },
			],
			NOW,
		);
		expect(groups[0]?.day).toBe("today");
		expect(groups[0]?.answers[0]?.id).toBe("new");
		expect(groups[1]?.day).toBe("yesterday");
	});
});

describe("plural", () => {
	it("picks one or other and fills the count", () => {
		const forms = {
			one: "{count} wacht op jou",
			other: "{count} wachten op jou",
		};
		expect(plural("nl", 1, forms)).toBe("1 wacht op jou");
		expect(plural("nl", 24, forms)).toBe("24 wachten op jou");
	});
});
