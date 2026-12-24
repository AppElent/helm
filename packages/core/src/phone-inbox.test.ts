import { describe, expect, it } from "vitest";
import type { Answer, Item } from "./items.ts";
import { PHONE_MESSAGES } from "./messages.ts";
import {
	answerState,
	buildNow,
	failedDeliveryBanner,
	groupAnswersByDay,
	headMoved,
	isInNow,
	nowHeader,
	optionEnabled,
	orderedRefs,
	rowAction,
	rowTitle,
	stackWaitRange,
	stackWaitText,
	waitGroup,
	waitLabel,
} from "./phone-inbox.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 30, 12, 0);

function item(overrides: Partial<Item> = {}): Item {
	return {
		id: overrides.id ?? "i1",
		displayId: "APP-1",
		section: "choice",
		kind: "choice",
		title: "A choice",
		options: [{ label: "Ja" }, { label: "Nee" }],
		recommended: 0,
		refs: [],
		blocksWork: false,
		status: "open",
		createdAt: NOW - HOUR,
		version: 1,
		origin: { type: "mcp", client: "OpenBot" },
		...overrides,
	};
}

function answer(overrides: Partial<Answer> = {}): Answer {
	return {
		id: "a1",
		itemId: "i1",
		item: {
			title: "t",
			displayId: "APP-1",
			refs: [],
			section: "merge",
			kind: "merge",
		},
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
		expect(waitLabel(NOW - 3 * 60_000, NOW)).toEqual({
			value: 3,
			unit: "m",
			overdue: false,
		});
	});
});

describe("isInNow", () => {
	it("keeps open items and only provider items with a question", () => {
		expect(isInNow(item())).toBe(true);
		expect(isInNow(item({ status: "answered" }))).toBe(false);
		expect(isInNow(item({ section: "triaged" }))).toBe(true);
		expect(isInNow(item({ section: "triaged", uncertainty: "geen app" }))).toBe(
			true,
		);
		expect(isInNow(item({ section: "new" }))).toBe(true);
		const origin = { type: "pull" as const, provider: "Linear" };
		expect(isInNow(item({ section: "new", origin }))).toBe(false);
		expect(isInNow(item({ section: "triaged", origin }))).toBe(false);
		expect(
			isInNow(item({ section: "new", origin, uncertainty: "missing scope" })),
		).toBe(true);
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
		item({
			id: "4",
			section: "triaged",
			origin: { type: "pull", provider: "Linear" },
		}),
	];

	it("counts, finds the oldest and blocking work", () => {
		const header = nowHeader(items);
		expect(header.count).toBe(3);
		expect(header.oldest?.id).toBe("1");
		expect(header.blocking).toBe(1);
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

	it("opens a setup proposal and a weekly rule suggestion", () => {
		expect(rowAction(item({ kind: "setup" }))).toEqual({ type: "open" });
		expect(rowAction(item({ kind: "ruleReview" }))).toEqual({ type: "open" });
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

describe("answers", () => {
	it("matches the web for an answer without deliveries", () => {
		expect(answerState(answer())).toBe("pending");
		expect(answerState(answer({ pulledViaMcpAt: NOW }))).toBe("done");
		for (const section of ["new", "triaged"] as const) {
			expect(
				answerState(
					answer({
						item: {
							title: "t",
							displayId: "APP-1",
							refs: [],
							section,
							kind: "triage",
						},
					}),
				),
			).toBe("done");
		}
	});

	it("aggregates delivery state", () => {
		expect(
			answerState(
				answer({
					deliveries: [
						{ id: "d", action: "issue.comment", target: "x", state: "done" },
					],
				}),
			),
		).toBe("done");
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

	it("takes a stack's wait unit from its oldest item", () => {
		const range = (...ages: number[]) =>
			stackWaitRange(
				ages.map((age) => item({ createdAt: NOW - age })),
				NOW,
			);
		expect(range(2 * HOUR, 9 * HOUR)).toEqual({ unit: "h", min: 2, max: 9 });
		expect(range(5 * MINUTE, 40 * MINUTE)).toEqual({
			unit: "m",
			min: 5,
			max: 40,
		});
		expect(range(10_000, 30_000)).toEqual({ unit: "now", min: 0, max: 0 });
		expect(range(30 * MINUTE, 20 * HOUR)).toEqual({
			unit: "h",
			min: 0,
			max: 20,
		});
		expect(range(50 * HOUR, 6 * DAY + HOUR)).toEqual({
			unit: "d",
			min: 2,
			max: 6,
		});
	});

	it("writes a stack's wait in both languages, never 0u", () => {
		const nl = PHONE_MESSAGES.nl.inbox;
		const en = PHONE_MESSAGES.en.inbox;
		expect(stackWaitText({ unit: "h", min: 4, max: 4 }, nl)).toBe("4u");
		expect(stackWaitText({ unit: "h", min: 4, max: 4 }, en)).toBe("4h");
		expect(stackWaitText({ unit: "h", min: 2, max: 9 }, nl)).toBe("2–9u");
		expect(stackWaitText({ unit: "now", min: 0, max: 0 }, nl)).toBe("<1 min");
		expect(stackWaitText({ unit: "m", min: 5, max: 40 }, nl)).toBe("5–40 min");
		expect(stackWaitText({ unit: "m", min: 12, max: 12 }, en)).toBe("12 min");
		expect(stackWaitText({ unit: "d", min: 2, max: 6 }, nl)).toBe("2–6d");
		expect(stackWaitText({ unit: "d", min: 3, max: 3 }, en)).toBe("3d");
	});

	it("drops the item's own ID from the front of a row title", () => {
		expect(rowTitle("APP-1096: Welke regel geldt?", "APP-1096")).toBe(
			"Welke regel geldt?",
		);
		expect(rowTitle("[APP-1096] — Welke regel?", "APP-1096")).toBe(
			"Welke regel?",
		);
		expect(rowTitle("[APP-1096] Welke regel?", "APP-1096")).toBe(
			"Welke regel?",
		);
		expect(rowTitle("APP-1096 Welke regel?", "APP-1096")).toBe(
			"APP-1096 Welke regel?",
		);
		expect(rowTitle("Fix APP-1096: later", "APP-1096")).toBe(
			"Fix APP-1096: later",
		);
		expect(rowTitle("APP-10961: other", "APP-1096")).toBe("APP-10961: other");
		expect(rowTitle("APP-1096:", "APP-1096")).toBe("APP-1096:");
		expect(rowTitle("APP-1096: x", "")).toBe("APP-1096: x");
	});
});
