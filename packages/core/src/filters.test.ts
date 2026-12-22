import { describe, expect, it } from "vitest";
import {
	activeChips,
	activeFilterCount,
	applyFilters,
	type FilterFacts,
	facets,
	filtersStorageKey,
	hasFilters,
	type InboxFilters,
	NO_FILTERS,
	parseFilters,
	removeChip,
	serializeFilters,
	sourceName,
	toggle,
} from "./filters.ts";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 21, 12);

function facts(over: Partial<FilterFacts> & { id: string }): FilterFacts & {
	id: string;
} {
	return {
		section: "hands",
		blocksWork: false,
		createdAt: NOW - HOUR,
		text: [over.id],
		...over,
	};
}

const rows = [
	facts({
		id: "strava",
		section: "hands",
		blocksWork: true,
		estimateMinutes: 3,
		createdAt: NOW - 9 * 24 * HOUR,
		source: "Claude Code",
		app: "Foundry",
		text: ["Zet de Strava-sleutel in Infisical", "APP-1702"],
	}),
	facts({
		id: "agenda",
		section: "hands",
		estimateMinutes: 2,
		createdAt: NOW - 30 * HOUR,
		source: "Codex",
		app: "Gather",
		text: ["Koppel de gedeelde agenda", "APP-1688", undefined, "Google OAuth"],
	}),
	facts({
		id: "testflight",
		section: "test",
		estimateMinutes: 15,
		createdAt: NOW - 3 * HOUR,
		source: "Claude Code",
		app: "Helm",
		text: ["Test de nieuwe build", "APP-1900"],
	}),
	facts({
		id: "no-estimate",
		section: "test",
		createdAt: NOW - 2 * HOUR,
		app: "Helm",
		text: ["Probeer de widget", "APP-1901"],
	}),
];

const ids = (filters: InboxFilters, query = "") =>
	applyFilters(rows, (row) => row, filters, query, NOW).map((row) => row.id);

describe("applyFilters", () => {
	it("keeps everything without filters", () => {
		expect(ids(NO_FILTERS)).toEqual([
			"strava",
			"agenda",
			"testflight",
			"no-estimate",
		]);
	});

	it("ors values inside a group", () => {
		expect(ids({ ...NO_FILTERS, apps: ["Foundry", "Gather"] })).toEqual([
			"strava",
			"agenda",
		]);
	});

	it("ands groups together", () => {
		expect(
			ids({
				...NO_FILTERS,
				sections: ["hands"],
				time: "quick",
				apps: ["Foundry", "Gather"],
				blocking: "no",
			}),
		).toEqual(["agenda"]);
	});

	it("leaves items without an estimate out of both time filters", () => {
		expect(ids({ ...NO_FILTERS, time: "quick" })).toEqual(["strava", "agenda"]);
		expect(ids({ ...NO_FILTERS, time: "long" })).toEqual(["testflight"]);
	});

	it("filters on wait longer than a day or a week", () => {
		expect(ids({ ...NO_FILTERS, age: "day" })).toEqual(["strava", "agenda"]);
		expect(ids({ ...NO_FILTERS, age: "week" })).toEqual(["strava"]);
	});

	it("filters on source; rows without one never match a source", () => {
		expect(ids({ ...NO_FILTERS, sources: ["Claude Code"] })).toEqual([
			"strava",
			"testflight",
		]);
	});

	it("searches title, ID and details, case-insensitively", () => {
		expect(ids(NO_FILTERS, "strava")).toEqual(["strava"]);
		expect(ids(NO_FILTERS, "app-1901")).toEqual(["no-estimate"]);
		expect(ids(NO_FILTERS, "oauth")).toEqual(["agenda"]);
	});

	it("returns nothing when the combination matches no row", () => {
		expect(ids({ ...NO_FILTERS, sections: ["test"], age: "week" })).toEqual([]);
		expect(ids({ ...NO_FILTERS, apps: ["Helm"] }, "strava")).toEqual([]);
	});
});

describe("facets", () => {
	it("counts each option with the other groups applied", () => {
		const f = facets(
			rows,
			{ ...NO_FILTERS, sections: ["hands"], time: "quick" },
			"",
			NOW,
		);
		expect(f.sections).toEqual([
			{ value: "test", count: 0 },
			{ value: "hands", count: 2 },
		]);
		expect(f.time).toEqual({ quick: 2, long: 0 });
		expect(f.blocking).toEqual({ yes: 1, no: 1 });
		expect(f.apps).toEqual([
			{ value: "Foundry", count: 1 },
			{ value: "Gather", count: 1 },
			{ value: "Helm", count: 0 },
		]);
	});

	it("keeps a chosen value that no longer occurs, with 0", () => {
		const f = facets(rows, { ...NO_FILTERS, apps: ["Fairway"] }, "", NOW);
		expect(f.apps.find((a) => a.value === "Fairway")).toEqual({
			value: "Fairway",
			count: 0,
		});
	});

	it("follows the search", () => {
		const f = facets(rows, NO_FILTERS, "strava", NOW);
		expect(f.sources).toEqual([
			{ value: "Claude Code", count: 1 },
			{ value: "Codex", count: 0 },
		]);
	});

	it("says whether Blokkeert werk and Tijd can split the list", () => {
		expect(facets(rows, NO_FILTERS, "", NOW).splits).toEqual({
			blocking: true,
			time: true,
		});
		// Pulled issues: nothing blocks work and nothing has an estimate.
		const issues = [facts({ id: "a" }), facts({ id: "b" })];
		expect(facets(issues, NO_FILTERS, "", NOW).splits).toEqual({
			blocking: false,
			time: false,
		});
		// A chosen value stays visible, so it can be removed.
		expect(
			facets(issues, { ...NO_FILTERS, blocking: "yes", time: "quick" }, "", NOW)
				.splits,
		).toEqual({ blocking: true, time: true });
	});
});

describe("chips and counts", () => {
	const filters: InboxFilters = {
		sections: ["hands"],
		time: "quick",
		sources: [],
		apps: ["Foundry", "Gather"],
	};

	it("counts active values and lists them as chips", () => {
		expect(activeFilterCount(filters)).toBe(4);
		expect(activeChips(filters)).toEqual([
			{ group: "sections", value: "hands" },
			{ group: "time", value: "quick" },
			{ group: "apps", value: "Foundry" },
			{ group: "apps", value: "Gather" },
		]);
		expect(hasFilters(NO_FILTERS)).toBe(false);
		expect(hasFilters(NO_FILTERS, " x ")).toBe(true);
	});

	it("removes one chip at a time", () => {
		const less = removeChip(filters, { group: "time", value: "quick" });
		expect(less.time).toBeUndefined();
		expect(less.apps).toEqual(["Foundry", "Gather"]);
		expect(removeChip(less, { group: "apps", value: "Gather" }).apps).toEqual([
			"Foundry",
		]);
	});

	it("toggles values", () => {
		expect(toggle(["a"], "b")).toEqual(["a", "b"]);
		expect(toggle(["a", "b"], "a")).toEqual(["b"]);
	});
});

describe("storage", () => {
	it("round-trips", () => {
		const filters: InboxFilters = {
			sections: ["test"],
			blocking: "yes",
			age: "week",
			sources: ["Codex"],
			apps: [],
		};
		expect(parseFilters(serializeFilters(filters))).toEqual(filters);
	});

	it("keeps more sources than fit on a screen", () => {
		const sources = Array.from({ length: 51 }, (_, i) => `agent-${i}`);
		const filters = { ...NO_FILTERS, sources };
		expect(parseFilters(serializeFilters(filters)).sources).toHaveLength(51);
	});

	it("keys the filters per account and list", () => {
		expect(filtersStorageKey("user_a", "now")).not.toBe(
			filtersStorageKey("user_b", "now"),
		);
		expect(filtersStorageKey("user_a", "now")).not.toBe(
			filtersStorageKey("user_a", "actions"),
		);
	});

	it("drops malformed or unknown values", () => {
		expect(parseFilters(null)).toEqual(NO_FILTERS);
		expect(parseFilters("{not json")).toEqual(NO_FILTERS);
		expect(parseFilters('"x"')).toEqual(NO_FILTERS);
		expect(
			parseFilters(
				JSON.stringify({
					sections: ["hands", "bogus", 3],
					blocking: "maybe",
					time: "long",
					apps: ["Helm", "Helm", ""],
				}),
			),
		).toEqual({
			sections: ["hands"],
			time: "long",
			sources: [],
			apps: ["Helm"],
		});
	});
});

describe("sourceName", () => {
	it("names the agent or the provider", () => {
		expect(sourceName({ type: "mcp", client: "Claude Code" })).toBe(
			"Claude Code",
		);
		expect(sourceName({ type: "pull", provider: "linear" })).toBe("Linear");
	});
});
