import { describe, expect, it } from "vitest";
import { plural } from "./i18n.ts";
import {
	answerState,
	buildNowGroups,
	groupAnswersByDay,
	headMoved,
	type InboxRow,
	issueInNow,
	matchesSearch,
	needsRecentSignIn,
	oneTapOptions,
	sectionsInGroup,
	waitGroup,
	waitParts,
} from "./inbox.ts";
import type { Answer, Item, TriageIssue } from "./view.ts";

const HOUR = 3_600_000;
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
		expect([stack.minHours, stack.maxHours]).toEqual([25, 26]);
		expect(stack.recommendedLabel).toBe("Mergen");
		expect(stack.blocking).toBe(1);
		expect(recent?.entries[1]).toMatchObject({ type: "item", id: "c" });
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

	it("shows New always and Triaged only when unsure", () => {
		expect(issueInNow({ ...issue, scope: "new" })).toBe(true);
		expect(issueInNow(issue)).toBe(false);
		expect(issueInNow({ ...issue, unsure: "riskVsPriority" })).toBe(true);
	});

	it("searches by ID and title", () => {
		const r = row(makeItem());
		expect(matchesSearch(r, "app-333")).toBe(true);
		expect(matchesSearch(r, "afspraken")).toBe(true);
		expect(matchesSearch(r, "foundry")).toBe(false);
		expect(matchesSearch({ type: "issue", id: "t1", issue }, "832")).toBe(true);
	});
});

describe("sections", () => {
	it("keeps the fixed order per group and leaves hidden ones out", () => {
		expect(sectionsInGroup("decide")).toEqual([
			"design",
			"merge",
			"release",
			"choice",
			"feedback",
		]);
		expect(sectionsInGroup("do", ["test"])).toEqual(["hands"]);
		expect(sectionsInGroup("review")).toEqual(["new", "triaged"]);
	});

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
