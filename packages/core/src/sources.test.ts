import { describe, expect, it } from "vitest";
import { LIMITS } from "./model.ts";
import {
	appChoices,
	choiceFor,
	failingSource,
	failingSourceKey,
	groupEditable,
	groupLabelNames,
	issueTeamId,
	prefixLabelApp,
	pulledChoices,
	riskChoices,
	riskTier,
	type SourceCatalog,
	type SourceView,
	sectionHasSource,
	showsChoice,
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
		expect(sourceErrorOf("rateLimited")).toBe("rateLimited");
		expect(sourceErrorOf("slowDown")).toBe("unreachable");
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
		expect(typeChoices(group, "Bug")).toEqual(["Bug", "Incident"]);
	});

	it("keeps the row's value so the picker shows it", () => {
		expect(typeChoices(FIXED, "Incident")).toEqual([
			"feature",
			"bug",
			"Incident",
		]);
		expect(typeChoices([], undefined)).toEqual([]);
		expect(typeChoices(["Bug"], "Oud")).toEqual(["Bug", "Oud"]);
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

describe("Triaged picker choices (APP-1327)", () => {
	const long = `Platform ${"x".repeat(70)}`;
	const catalog: SourceCatalog = {
		viewerId: "me",
		teams: [{ id: "t-eng", key: "ENG", name: "Engineering" }],
		projects: [
			{ id: "p1", name: "Helm", teamIds: ["t-eng"] },
			{ id: "p2", name: long, teamIds: ["t-eng"] },
		],
		labels: [
			{ id: "g-risk", name: "Risk", color: "", isGroup: true },
			{
				id: "r1",
				name: "risk:low",
				color: "",
				isGroup: false,
				parentId: "g-risk",
			},
			{
				id: "r2",
				name: "Hoog risico",
				color: "",
				isGroup: false,
				parentId: "g-risk",
			},
			{
				id: "r3",
				name: "Onbekend",
				color: "",
				isGroup: false,
				parentId: "g-risk",
			},
			{ id: "g-type", name: "Type", color: "", isGroup: true },
			{ id: "y1", name: "Bug", color: "", isGroup: false, parentId: "g-type" },
			{
				id: "y2",
				name: "Incident",
				color: "",
				isGroup: false,
				parentId: "g-type",
			},
		],
		states: [],
		users: [],
	};
	const fields = {
		app: { from: "project" as const },
		type: { labelGroup: "g-type" },
		risk: { labelGroup: "g-risk" },
	};

	it("reads risk label names in both languages", () => {
		expect(riskTier("risk:low")).toBe("low");
		expect(riskTier("Middel")).toBe("med");
		expect(riskTier("Hoog risico")).toBe("high");
		expect(riskTier("Onbekend")).toBeUndefined();
	});

	it("offers only the risk tiers the group has a label for", () => {
		expect(riskChoices(catalog, "g-risk")).toEqual(["low", "high"]);
		expect(riskChoices(catalog, "g-type")).toEqual([]);
		const choices = pulledChoices(catalog, fields, "ENG-1", { risk: "high" });
		expect(choices.risk).toEqual({
			status: "ready",
			values: ["low", "high"],
			selected: "high",
		});
	});

	it("offers no values that would fail before the catalog is in, or when it failed", () => {
		const current = { app: "Helm", type: "Bug", risk: "low" };
		const loading = pulledChoices("loading", fields, "ENG-1", current);
		expect(loading).toEqual({
			app: { status: "loading", selected: "Helm" },
			type: { status: "loading", selected: "Bug" },
			risk: { status: "loading", selected: "low" },
		});
		const failed = pulledChoices("failed", fields, "ENG-1", {});
		expect(failed.app.status).toBe("unavailable");
		expect(failed.type.status).toBe("unavailable");
		expect(failed.risk.status).toBe("unavailable");
		// A field Triaged cannot change needs no catalog: it shows the row's value.
		const locked = pulledChoices(
			"loading",
			{ app: { from: "team" } },
			"ENG-1",
			{
				app: "Engineering",
				type: "Bug",
			},
		);
		expect(locked.app).toEqual({
			status: "ready",
			values: ["Engineering"],
			selected: "Engineering",
		});
		expect(locked.type).toEqual({
			status: "ready",
			values: ["Bug"],
			selected: "Bug",
		});
		expect(locked.risk).toEqual({ status: "ready", values: [] });
	});

	it("offers Soort from the group only, never Helm's fixed types", () => {
		const choices = pulledChoices(catalog, fields, "ENG-1", {});
		expect(choices.type).toEqual({
			status: "ready",
			values: ["Bug", "Incident"],
		});
	});

	it("offers a long project by its full name, not the row's cut value", () => {
		const cut = long.slice(0, LIMITS.app);
		const choices = pulledChoices(catalog, fields, "ENG-1", { app: cut });
		expect(choices.app).toEqual({
			status: "ready",
			values: ["Helm", long],
			selected: long,
		});
		expect(appChoices(catalog, fields, "ENG-1", cut)).toEqual(["Helm", long]);
		expect(choiceFor(["Helm", long], cut, LIMITS.app)).toBe(long);
		// A value with no project still shows, so the picker names it.
		expect(appChoices(catalog, fields, "ENG-1", "Oud")).toEqual([
			"Helm",
			long,
			"Oud",
		]);
	});

	it("knows when the row shows a choice it keeps cut", () => {
		const cut = long.slice(0, LIMITS.app);
		expect(showsChoice(cut, long, LIMITS.app)).toBe(true);
		expect(showsChoice("Helm", "Helm", LIMITS.app)).toBe(true);
		expect(showsChoice("Hel", "Helm", LIMITS.app)).toBe(false);
		expect(showsChoice(undefined, "Helm", LIMITS.app)).toBe(false);
	});
});
