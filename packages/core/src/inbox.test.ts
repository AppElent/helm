import { describe, expect, it } from "vitest";
import {
	answerState,
	applyFilter,
	buildNow,
	failedDeliveryBanner,
	filterChips,
	groupAnswersByDay,
	handsSteps,
	headMoved,
	isInNow,
	needsConfirmation,
	nowHeader,
	optionEnabled,
	orderedRefs,
	rowAction,
	stackWaitRange,
	waitGroup,
	waitLabel,
} from "./inbox.ts";
import type { Answer, Item } from "./items.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 30, 12, 0);

function item(overrides: Partial<Item> = {}): Item {
	return {
		id: overrides.id ?? "i1",
		displayId: "APP-1",
		section: "decisions",
		kind: "choice",
		title: "A choice",
		options: [{ label: "Ja" }, { label: "Nee" }],
		recommended: 0,
		refs: [],
		blocksWork: false,
		status: "open",
		createdAt: NOW - HOUR,
		origin: { type: "mcp", client: "OpenBot" },
		...overrides,
	};
}

function answer(overrides: Partial<Answer> = {}): Answer {
	return {
		id: "a1",
		itemId: "i1",
		item: { title: "t", displayId: "APP-1", section: "merge" },
		choice: "Mergen",
		at: NOW,
		deliveries: [],
		...overrides,
	};
}

describe("waitGroup and waitLabel", () => {
	it("splits at 48 hours and 7 days", () => {
		expect(waitGroup(NOW - 47 * HOUR, NOW)).toBe("recent");
		expect(waitGroup(NOW - 48 * HOUR, NOW)).toBe("week");
		expect(waitGroup(NOW - 7 * DAY, NOW)).toBe("week");
		expect(waitGroup(NOW - 7 * DAY - 1, NOW)).toBe("older");
	});

	it("shows hours under 48 hours, days after, red past a week", () => {
		expect(waitLabel(NOW - 26 * HOUR, NOW)).toEqual({
			value: 26,
			unit: "h",
			overdue: false,
		});
		expect(waitLabel(NOW - 3 * DAY, NOW)).toEqual({
			value: 3,
			unit: "d",
			overdue: false,
		});
		expect(waitLabel(NOW - 10 * DAY, NOW)).toEqual({
			value: 10,
			unit: "d",
			overdue: true,
		});
		expect(waitLabel(NOW + HOUR, NOW).value).toBe(0);
	});
});

describe("isInNow", () => {
	it("keeps open items and only doubtful Triaged ones", () => {
		expect(isInNow(item())).toBe(true);
		expect(isInNow(item({ status: "answered" }))).toBe(false);
		expect(isInNow(item({ section: "triaged" }))).toBe(false);
		expect(isInNow(item({ section: "triaged", uncertainty: "geen app" }))).toBe(
			true,
		);
		expect(isInNow(item({ section: "new" }))).toBe(true);
	});
});

describe("buildNow", () => {
	it("sorts oldest first, hides empty groups and stacks same section and app", () => {
		const groups = buildNow(
			[
				item({
					id: "m1",
					section: "merge",
					app: "Gather",
					createdAt: NOW - 5 * HOUR,
				}),
				item({
					id: "m2",
					section: "merge",
					app: "Gather",
					createdAt: NOW - 3 * HOUR,
				}),
				item({ id: "c1", app: "Gather", createdAt: NOW - 4 * HOUR }),
				item({ id: "old", createdAt: NOW - 10 * DAY }),
				item({ id: "done", status: "answered" }),
			],
			NOW,
		);
		expect(groups.map((group) => [group.key, group.count])).toEqual([
			["older", 1],
			["recent", 3],
		]);
		const recent = groups[1]?.rows ?? [];
		expect(
			recent.map((row) =>
				row.type === "stack" ? row.items.map((i) => i.id) : row.item.id,
			),
		).toEqual([["m1", "m2"], "c1"]);
	});

	it("does not stack across wait groups or without an app", () => {
		const groups = buildNow(
			[
				item({
					id: "a",
					section: "merge",
					app: "Gather",
					createdAt: NOW - 3 * DAY,
				}),
				item({
					id: "b",
					section: "merge",
					app: "Gather",
					createdAt: NOW - HOUR,
				}),
				item({ id: "c", section: "merge", createdAt: NOW - HOUR }),
				item({ id: "d", section: "merge", createdAt: NOW - HOUR }),
			],
			NOW,
		);
		expect(
			groups.flatMap((group) => group.rows.map((row) => row.type)),
		).toEqual(["item", "item", "item", "item"]);
	});
});

describe("nowHeader and filters", () => {
	const items = [
		item({ id: "1", blocksWork: true, createdAt: NOW - 30 * HOUR }),
		item({ id: "2", section: "merge" }),
		item({ id: "3", section: "merge" }),
		item({ id: "4", section: "triaged" }),
	];

	it("counts, finds the oldest and blocking work", () => {
		const header = nowHeader(items);
		expect(header.count).toBe(3);
		expect(header.oldest?.id).toBe("1");
		expect(header.blocking).toBe(1);
	});

	it("chips: All, Blocking when > 0, then sections by count", () => {
		expect(filterChips(items)).toEqual([
			{ filter: { type: "all" }, count: 3 },
			{ filter: { type: "blocking" }, count: 1 },
			{ filter: { type: "section", section: "merge" }, count: 2 },
			{ filter: { type: "section", section: "decisions" }, count: 1 },
		]);
		expect(
			filterChips([item()]).some((chip) => chip.filter.type === "blocking"),
		).toBe(false);
		expect(applyFilter(items, { type: "blocking" }).map((i) => i.id)).toEqual([
			"1",
		]);
		expect(
			applyFilter(items, { type: "section", section: "merge" }),
		).toHaveLength(2);
	});
});

describe("rowAction", () => {
	it("one-taps the recommendation with a short second option", () => {
		expect(
			rowAction(
				item({
					section: "merge",
					options: [{ label: "Mergen" }, { label: "Niet nu" }],
				}),
			),
		).toEqual({
			type: "oneTap",
			primary: 0,
			secondary: 1,
		});
		expect(
			rowAction(
				item({
					options: [{ label: "Ja" }, { label: "Een veel te lang label" }],
				}),
			),
		).toEqual({ type: "oneTap", primary: 0 });
	});

	it("opens Design, Release, By hand, items without advice and moved heads", () => {
		for (const section of ["design", "release", "hands"] as const) {
			expect(rowAction(item({ section }))).toEqual({ type: "open" });
		}
		expect(rowAction(item({ recommended: undefined }))).toEqual({
			type: "open",
		});
		expect(rowAction(item({ recommended: 5 }))).toEqual({ type: "open" });
		const moved = item({
			section: "merge",
			options: [{ label: "Niet nu" }, { label: "Mergen", merges: true }],
			recommended: 0,
			refs: [
				{
					kind: "pr",
					provider: "GitHub",
					externalId: "1",
					url: "https://x",
					headSha: "aaa",
				},
			],
			pr: { currentHeadSha: "bbb" },
		});
		expect(headMoved(moved)).toBe(true);
		expect(rowAction(moved)).toEqual({ type: "open" });
		expect(optionEnabled(moved, 0)).toBe(true);
		expect(optionEnabled(moved, 1)).toBe(false);
	});
});

describe("needsConfirmation", () => {
	it("asks for merge and release when the last confirmation is 5 minutes old", () => {
		expect(needsConfirmation("merge", null, NOW)).toBe(true);
		expect(needsConfirmation("release", NOW - 4 * 60_000, NOW)).toBe(false);
		expect(needsConfirmation("release", NOW - 5 * 60_000, NOW)).toBe(true);
		expect(needsConfirmation("decisions", null, NOW)).toBe(false);
	});
});

describe("answers", () => {
	it("aggregates delivery state", () => {
		expect(answerState(answer())).toBe("done");
		expect(
			answerState(
				answer({
					deliveries: [
						{ id: "d", action: "issue.comment", target: "x", state: "pending" },
					],
				}),
			),
		).toBe("pending");
		expect(
			answerState(
				answer({
					deliveries: [
						{ id: "d", action: "issue.comment", target: "x", state: "pending" },
						{
							id: "e",
							action: "callback.notify",
							target: "y",
							state: "failed",
						},
					],
				}),
			),
		).toBe("failed");
	});

	it("groups by local day, newest first", () => {
		const groups = groupAnswersByDay(
			[
				answer({ id: "a", at: NOW - HOUR }),
				answer({ id: "b", at: NOW - DAY }),
				answer({ id: "c", at: NOW - 5 * DAY }),
				answer({ id: "d", at: NOW }),
			],
			NOW,
			0,
		);
		expect(
			groups.map((group) => [group.day.type, group.answers.map((a) => a.id)]),
		).toEqual([
			["today", ["d", "a"]],
			["yesterday", ["b"]],
			["date", ["c"]],
		]);
	});

	it("shows the newest undismissed failure as the banner", () => {
		const failed = (id: string, at: number) =>
			answer({
				id,
				at,
				deliveries: [
					{ id: "x", action: "callback.notify", target: "T3", state: "failed" },
				],
			});
		const answers = [
			failed("old", NOW - DAY),
			failed("new", NOW),
			answer({ id: "ok" }),
		];
		expect(failedDeliveryBanner(answers, new Set())?.id).toBe("new");
		expect(failedDeliveryBanner(answers, new Set(["new"]))?.id).toBe("old");
	});
});

describe("details helpers", () => {
	it("reads numbered steps with code", () => {
		expect(
			handsSteps(
				"Intro\n1. Open App Store Connect\n2) Run `pnpm verify` now\n- bullet",
			),
		).toEqual([
			{ text: "Open App Store Connect" },
			{ text: "Run  now", code: "pnpm verify" },
		]);
		expect(handsSteps(undefined)).toEqual([]);
	});

	it("orders refs issue, pr, thread, design, error", () => {
		const refs = (["error", "thread", "pr", "issue"] as const).map((kind) => ({
			kind,
			provider: "p",
			externalId: kind,
			url: "https://x",
		}));
		expect(orderedRefs(item({ refs })).map((ref) => ref.kind)).toEqual([
			"issue",
			"pr",
			"thread",
			"error",
		]);
	});

	it("reports a stack's wait range in hours", () => {
		expect(
			stackWaitRange(
				[
					item({ createdAt: NOW - 2 * HOUR }),
					item({ createdAt: NOW - 9 * HOUR }),
				],
				NOW,
			),
		).toEqual([2, 9]);
	});
});
