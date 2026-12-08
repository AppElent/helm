import { describe, expect, it } from "vitest";
import {
	appChoices,
	failingSource,
	failingSourceKey,
	groupEditable,
	groupLabelNames,
	issueTeamId,
	prefixLabelApp,
	type SourceView,
	sectionHasSource,
	sourceErrorOf,
	typeChoices,
} from "./sources.ts";

describe("sources", () => {
	it("names the first failing source a hidden list or set does not cover", () => {
		const failing = {
			id: "s2",
			enabled: true,
			lastError: "unreachable",
		} as SourceView;
		const off = {
			id: "s1",
			enabled: false,
			lastError: "revoked",
		} as SourceView;
		expect(failingSource([off, failing], [])?.id).toBe("s2");
		expect(failingSourceKey(failing)).toBe("s2:unreachable");
		expect(
			failingSource([failing], new Set(["s2:unreachable"])),
		).toBeUndefined();
		expect(failingSource([failing], ["s2:revoked"])?.id).toBe("s2");
		expect(failingSource(undefined, [])).toBeUndefined();
	});

	it("reads a stored sync error, unknown codes as unreachable", () => {
		expect(sourceErrorOf(undefined)).toBeUndefined();
		expect(sourceErrorOf(null)).toBeUndefined();
		expect(sourceErrorOf("revoked")).toBe("revoked");
		expect(sourceErrorOf("rateLimited")).toBe("unreachable");
	});

	it("knows when no enabled source fills a section", () => {
		const source = { enabled: true, section: "triaged" as const };
		expect(sectionHasSource([source], "triaged")).toBe(true);
		expect(sectionHasSource([source], "new")).toBe(false);
		expect(sectionHasSource([{ ...source, enabled: false }], "triaged")).toBe(
			false,
		);
	});
});

describe("Soort choices (APP-1198)", () => {
	const labels = [
		{ id: "g", name: "Type", color: "", isGroup: true },
		{ id: "a", name: "Incident", color: "", isGroup: false, parentId: "g" },
		{ id: "b", name: "Bug", color: "", isGroup: false, parentId: "g" },
		{ id: "c", name: "Klant", color: "", isGroup: false },
	];
	const FIXED = ["feature", "bug"];

	it("offers every label in the source's group, also custom ones", () => {
		const group = groupLabelNames({ labels }, "g");
		expect(group).toEqual(["Bug", "Incident"]);
		expect(typeChoices(FIXED, "Bug", group)).toEqual(["Bug", "Incident"]);
	});

	it("falls back to Helm's types until the group is known, keeping the row's value", () => {
		expect(typeChoices(FIXED, "Incident")).toEqual([
			"feature",
			"bug",
			"Incident",
		]);
		expect(typeChoices(FIXED, undefined, [])).toEqual(FIXED);
		expect(typeChoices(FIXED, "Oud", ["Bug"])).toEqual(["Bug", "Oud"]);
	});
});

describe("App choices on a pulled row", () => {
	const catalog = {
		teams: [
			{ id: "t-eng", key: "ENG", name: "Engineering" },
			{ id: "t-ops", key: "OPS", name: "Operations" },
		],
		projects: [
			{ id: "p1", name: "Helm", teamIds: ["t-eng"] },
			{ id: "p2", name: "Foundry", teamIds: ["t-ops"] },
			{ id: "p3", name: "Gather", teamIds: ["t-eng", "t-ops"] },
		],
		labels: [
			{ id: "g", name: "app:group", color: "", isGroup: true },
			{ id: "l1", name: "app:helm", color: "", isGroup: false },
			{
				id: "l2",
				name: "App: gather",
				color: "",
				isGroup: false,
				teamId: "t-eng",
			},
			{
				id: "l3",
				name: "app:foundry",
				color: "",
				isGroup: false,
				teamId: "t-ops",
			},
			{ id: "l4", name: "Bug", color: "", isGroup: false },
		],
	};

	it("reads the issue's team from its key", () => {
		expect(issueTeamId(catalog, "ENG-12")).toBe("t-eng");
		expect(issueTeamId(catalog, "MY-TEAM-3")).toBeUndefined();
		expect(issueTeamId(catalog, "12")).toBeUndefined();
	});

	it("offers the projects of the issue's team", () => {
		expect(appChoices(catalog, undefined, "ENG-1", undefined)).toEqual([
			"Gather",
			"Helm",
		]);
		// Unknown team: every project; the edit checks the team.
		expect(
			appChoices(catalog, { app: { from: "project" } }, "X-1", "Oud"),
		).toEqual(["Foundry", "Gather", "Helm", "Oud"]);
	});

	it("offers the prefix labels the issue can carry, by the App they name", () => {
		const fields = { app: { from: "labelPrefix" as const, prefix: "app:" } };
		expect(appChoices(catalog, fields, "ENG-1", undefined)).toEqual([
			"Gather",
			"Helm",
		]);
		expect(prefixLabelApp("App: gather", "app:")).toBe("Gather");
		expect(prefixLabelApp("Bug", "app:")).toBeUndefined();
	});

	it("offers only the row's value when App comes from the team", () => {
		expect(
			appChoices(catalog, { app: { from: "team" } }, "ENG-1", "Engineering"),
		).toEqual(["Engineering"]);
	});
});

describe("groupEditable", () => {
	it("lets Triaged change Soort and Risico only through a label group", () => {
		expect(groupEditable(undefined, "type")).toBe(false);
		expect(groupEditable({}, "risk")).toBe(false);
		expect(groupEditable({ risk: { labelGroup: " " } }, "risk")).toBe(false);
		expect(groupEditable({ type: { labelGroup: "g-type" } }, "type")).toBe(
			true,
		);
		expect(groupEditable({ type: { labelGroup: "g-type" } }, "risk")).toBe(
			false,
		);
	});
});
