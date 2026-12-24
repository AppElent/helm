import { describe, expect, it } from "vitest";
import {
	addsSensitive,
	describeChange,
	isoWeek,
	type ProposalInput,
	proposeRuleChange,
	weeksUntil,
} from "./rule-review.ts";

describe("weeksUntil", () => {
	it("starts each week on Monday 00:00 where the owner lives", () => {
		const [week] = weeksUntil(
			new Date("2026-12-24T12:00:00Z").getTime(),
			"Europe/Amsterdam",
			1,
		);
		expect(week).toEqual({
			label: "2026-W52",
			start: new Date("2026-12-20T23:00:00Z").getTime(),
			end: new Date("2026-12-27T23:00:00Z").getTime(),
		});
	});

	it("keeps calendar weeks across a DST change", () => {
		// Summer time starts Sunday 29 March 2026 in Amsterdam.
		const weeks = weeksUntil(
			new Date("2026-04-01T12:00:00Z").getTime(),
			"Europe/Amsterdam",
			2,
		);
		expect(
			weeks.map((w) => [w.label, new Date(w.start).toISOString()]),
		).toEqual([
			["2026-W13", "2026-03-22T23:00:00.000Z"],
			["2026-W14", "2026-03-29T22:00:00.000Z"],
		]);
		expect(weeks[0]?.end).toBe(weeks[1]?.start);
	});

	it("falls back to Amsterdam for an unknown zone", () => {
		const at = new Date("2026-12-24T12:00:00Z").getTime();
		expect(weeksUntil(at, "Not/AZone", 1)).toEqual(
			weeksUntil(at, undefined, 1),
		);
	});

	it("labels ISO weeks across the year boundary", () => {
		expect(isoWeek(2026, 12, 28)).toBe("2026-W53");
		expect(isoWeek(2027, 1, 4)).toBe("2027-W01");
		expect(isoWeek(2021, 1, 3)).toBe("2020-W53");
	});
});

const base: ProposalInput = {
	answerer: "agent",
	match: { sections: ["choice"], maxTier: "low" },
	lastWeek: { answered: 5, reversed: 0 },
	quietWeeks: 4,
	reversals: [],
};

describe("proposeRuleChange", () => {
	it("widens one tier after four quiet weeks and five answers", () => {
		expect(proposeRuleChange(base)).toEqual({
			op: "widen",
			match: { sections: ["choice"], maxTier: "med" },
		});
		expect(
			proposeRuleChange({ ...base, lastWeek: { answered: 4, reversed: 0 } }),
		).toBeNull();
		expect(proposeRuleChange({ ...base, quietWeeks: 3 })).toBeNull();
	});

	it("adds the next section at high, merge for agents only, never release", () => {
		const high = {
			...base,
			match: { ...base.match, maxTier: "high" as const },
		};
		expect(proposeRuleChange(high)).toMatchObject({
			match: { sections: ["choice", "feedback"] },
		});
		const last = {
			...high,
			match: {
				sections: ["choice", "feedback", "test", "release"] as const,
				maxTier: "high" as const,
			},
		};
		const agentWiden = proposeRuleChange({
			...last,
			match: { ...last.match, sections: [...last.match.sections] },
		});
		expect(agentWiden).toMatchObject({
			match: { sections: ["choice", "feedback", "test", "release", "merge"] },
		});
		expect(
			proposeRuleChange({
				...last,
				answerer: "default",
				match: { ...last.match, sections: ["choice", "feedback", "test"] },
			}),
		).toBeNull();
		expect(
			proposeRuleChange({
				...last,
				match: {
					...last.match,
					sections: ["choice", "feedback", "test", "merge"],
				},
			}),
		).toBeNull();
	});

	it("narrows at two reversals and 20 %", () => {
		const narrow = (answered: number, reversed: number) =>
			proposeRuleChange({
				...base,
				match: { sections: ["choice"], maxTier: "high" },
				quietWeeks: 0,
				lastWeek: { answered, reversed },
				reversals: [],
			});
		expect(narrow(10, 2)).toMatchObject({
			op: "narrow",
			match: { maxTier: "med" },
		});
		expect(narrow(11, 2)).toBeNull();
		expect(narrow(3, 1)).toBeNull();
	});

	it("drops a shared app or section before the tier, and turns off at low", () => {
		const input = {
			...base,
			quietWeeks: 0,
			lastWeek: { answered: 4, reversed: 2 },
		};
		expect(
			proposeRuleChange({
				...input,
				match: { sections: ["choice"], maxTier: "med", apps: ["a", "b"] },
				reversals: [
					{ app: "a", section: "choice" },
					{ app: "a", section: "choice" },
				],
			}),
		).toEqual({
			op: "narrow",
			match: { sections: ["choice"], maxTier: "med", apps: ["b"] },
			reason: { by: "app", name: "a", count: 2 },
		});
		expect(
			proposeRuleChange({
				...input,
				match: { sections: ["choice", "test"], maxTier: "med" },
				reversals: [
					{ app: "a", section: "test" },
					{ app: "b", section: "test" },
				],
			}),
		).toMatchObject({
			match: { sections: ["choice"] },
			reason: { by: "section", name: "test" },
		});
		expect(
			proposeRuleChange({
				...input,
				match: { sections: ["choice"], maxTier: "low" },
				reversals: [{ section: "choice" }, { section: "choice" }],
			}),
		).toEqual({ op: "disable", reason: { count: 2 } });
	});
});

describe("describeChange", () => {
	const copy = {
		upToTier: "tot risico {tier}",
		lowOnly: "alleen laag",
		alsoSection: "ook {section}",
		withoutSection: "zonder {section}",
		onlyApps: "alleen {apps}",
		sections: { choice: "Keuzes", merge: "Mergen" } as never,
		tiers: { low: "laag", med: "middel", high: "hoog" },
	};
	it("names the one changed field", () => {
		const m = { sections: ["choice" as const], maxTier: "med" as const };
		expect(describeChange(m, { ...m, maxTier: "high" }, copy)).toBe(
			"tot risico hoog",
		);
		expect(describeChange(m, { ...m, maxTier: "low" }, copy)).toBe(
			"alleen laag",
		);
		expect(
			describeChange(m, { ...m, sections: ["choice", "merge"] }, copy),
		).toBe("ook Mergen");
		expect(
			describeChange({ ...m, apps: ["a", "b"] }, { ...m, apps: ["b"] }, copy),
		).toBe("alleen b");
	});
	it("flags a change that adds merge or release", () => {
		const m = { sections: ["choice" as const], maxTier: "high" as const };
		expect(addsSensitive(m, { ...m, sections: ["choice", "merge"] })).toBe(
			true,
		);
		expect(addsSensitive(m, { ...m, maxTier: "med" })).toBe(false);
	});
});
