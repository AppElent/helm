import { describe, expect, it } from "vitest";
import {
	ageHours,
	ageParts,
	changedFields,
	cleanDraft,
	draftProblem,
	draftProblems,
	goneValues,
	isDirty,
	missingGroups,
} from "./source-draft.ts";
import {
	SOURCE_LIMITS,
	type SourceCatalog,
	type SourceDraft,
} from "./sources.ts";

const CATALOG: SourceCatalog = {
	viewerId: "u-1",
	teams: [{ id: "team_app", key: "APP", name: "AppElent" }],
	projects: [{ id: "prj_helm", name: "Helm" }],
	labels: [
		{ id: "lbl_twijfel", name: "twijfel", color: "#f00", isGroup: false },
		{ id: "lbl_design", name: "design", color: "#f00", isGroup: false },
		{ id: "lbl_group_type", name: "Type", color: "#999", isGroup: true },
		{ id: "lbl_group_risk", name: "Risk", color: "#999", isGroup: true },
	],
	states: [
		{ id: "st_todo", name: "Todo", type: "unstarted", teamId: "team_app" },
	],
	users: [{ id: "u-1", name: "Eric" }],
};

const SAVED: SourceDraft = {
	name: "Triaged this week",
	enabled: true,
	section: "triaged",
	filter: { team: "team_app", labels: ["lbl_design"] },
	unsure: { labels: ["lbl_twijfel"] },
	fields: { app: { from: "project" } },
};

describe("cleanDraft", () => {
	it("trims the name and drops empty values", () => {
		const draft = cleanDraft({
			...SAVED,
			name: "  Bugs  ",
			filter: { ...SAVED.filter, project: "", excludeLabels: [] },
			fields: { app: { from: "project" }, type: undefined },
		});
		expect(draft.name).toBe("Bugs");
		expect(draft.filter).toEqual({ labels: ["lbl_design"], team: "team_app" });
		expect(draft.filter).not.toHaveProperty("project");
		expect(draft.fields).toEqual({ app: { from: "project" } });
	});

	it("sends unsure only for Triaged, and none when it is empty", () => {
		expect(cleanDraft({ ...SAVED, section: "new" }).unsure).toBeUndefined();
		expect(cleanDraft(SAVED).unsure).toEqual({ labels: ["lbl_twijfel"] });
		expect(
			cleanDraft({ ...SAVED, unsure: { labels: [], missing: undefined } })
				.unsure,
		).toBeUndefined();
	});

	it("keeps an empty filter as an object", () => {
		expect(cleanDraft({ ...SAVED, filter: { labels: [] } }).filter).toEqual({});
	});
});

describe("changedFields", () => {
	it("is clean until a field changes, ignoring empty values", () => {
		const same: SourceDraft = {
			...SAVED,
			name: `${SAVED.name}  `,
			filter: { ...SAVED.filter, excludeLabels: [], project: undefined },
		};
		expect(isDirty(SAVED, same)).toBe(false);
		const changed: SourceDraft = {
			...SAVED,
			name: "Other",
			filter: { ...SAVED.filter, labels: ["lbl_blocked"] },
		};
		expect(changedFields(SAVED, changed)).toEqual(["name", "labels"]);
	});

	it("names the unsure label and missing parts apart", () => {
		const changed: SourceDraft = {
			...SAVED,
			unsure: { labels: ["lbl_design"], missing: ["priority"] },
		};
		expect(changedFields(SAVED, changed)).toEqual([
			"unsureLabels",
			"unsureMissing",
		]);
	});

	it("ignores unsure edits while in Nieuw", () => {
		const initial = { ...SAVED, section: "new" as const };
		expect(isDirty(initial, { ...initial, unsure: undefined })).toBe(false);
	});

	it("compares the time rule by its hours", () => {
		const day = {
			...SAVED,
			filter: { age: { field: "created", op: "within", hours: 72 } },
		} satisfies SourceDraft;
		expect(isDirty(day, structuredClone(day))).toBe(false);
		expect(
			changedFields(day, {
				...day,
				filter: { age: { ...day.filter.age, hours: 24 } },
			}),
		).toEqual(["time"]);
	});
});

describe("ageHours and ageParts", () => {
	it("reads the time rule in whole days or hours", () => {
		expect(ageParts(168)).toEqual({ amount: 7, unit: "days" });
		expect(ageParts(36)).toEqual({ amount: 36, unit: "hours" });
		expect(ageParts(12)).toEqual({ amount: 12, unit: "hours" });
	});

	it("turns a typed whole number above 0 into hours", () => {
		expect(ageHours("7", "days")).toBe(168);
		expect(ageHours(" 12 ", "hours")).toBe(12);
		expect(ageHours("0", "hours")).toBeUndefined();
		expect(ageHours("1.5", "days")).toBeUndefined();
		expect(ageHours("", "days")).toBeUndefined();
		expect(ageHours(String(SOURCE_LIMITS.ageHours), "hours")).toBe(
			SOURCE_LIMITS.ageHours,
		);
		expect(
			ageHours(String(SOURCE_LIMITS.ageHours + 1), "hours"),
		).toBeUndefined();
	});
});

describe("goneValues", () => {
	it("finds values the provider no longer has, and none without a catalog", () => {
		const draft: SourceDraft = {
			...SAVED,
			filter: {
				team: "team_gone",
				labels: ["lbl_design", "lbl_gone"],
				states: ["type:started", "st_gone"],
				assignee: "u-gone",
			},
		};
		expect(goneValues(draft, undefined)).toEqual([]);
		expect(goneValues(draft, CATALOG)).toEqual([
			{ field: "team", kind: "team", id: "team_gone" },
			{ field: "labels", kind: "label", id: "lbl_gone" },
			{ field: "states", kind: "state", id: "st_gone" },
			{ field: "assignee", kind: "user", id: "u-gone" },
		]);
		expect(
			goneValues({ ...draft, filter: { assignee: "me" } }, CATALOG),
		).toEqual([]);
	});

	it("checks label groups and plain labels apart", () => {
		const draft: SourceDraft = {
			...SAVED,
			filter: { labels: ["lbl_group_type"] },
			unsure: { labels: ["lbl_group_risk"] },
			fields: {
				type: { labelGroup: "lbl_design" },
				risk: { labelGroup: "lbl_group_risk" },
			},
		};
		expect(goneValues(draft, CATALOG)).toEqual([
			{ field: "labels", kind: "label", id: "lbl_group_type" },
			{ field: "unsureLabels", kind: "label", id: "lbl_group_risk" },
			{ field: "type", kind: "label", id: "lbl_design" },
		]);
	});

	it("skips unsure labels for Nieuw", () => {
		const draft: SourceDraft = {
			...SAVED,
			section: "new",
			unsure: { labels: ["lbl_gone"] },
		};
		expect(goneValues(draft, CATALOG)).toEqual([]);
	});
});

describe("draftProblems", () => {
	it("refuses in field order: name, gone values, the prefix, then Soort", () => {
		const draft: SourceDraft = {
			...SAVED,
			name: " ",
			filter: { ...SAVED.filter, project: "prj_gone" },
			fields: {
				app: { from: "labelPrefix", prefix: " " },
				type: { labelGroup: "lbl_gone" },
			},
		};
		expect(draftProblems(draft, CATALOG).map((p) => p.field)).toEqual([
			"name",
			"project",
			"app",
			"type",
		]);
		expect(draftProblem(draft, CATALOG)).toEqual({
			type: "name",
			field: "name",
		});
	});

	it("names the first gone value, or the prefix, or nothing", () => {
		expect(
			draftProblem(
				{ ...SAVED, filter: { ...SAVED.filter, project: "prj_gone" } },
				CATALOG,
			),
		).toMatchObject({ type: "gone", value: { field: "project" } });
		expect(
			draftProblem(
				{ ...SAVED, fields: { app: { from: "labelPrefix", prefix: " " } } },
				CATALOG,
			),
		).toEqual({ type: "prefix", field: "app" });
		expect(draftProblem(SAVED, CATALOG)).toBeNull();
	});

	it("counts Labelgroep without a group as a change, so Save can refuse it", () => {
		const draft: SourceDraft = {
			...SAVED,
			fields: { ...SAVED.fields, type: { labelGroup: "" } },
		};
		expect(changedFields(SAVED, draft)).toEqual(["type"]);
		expect(draftProblem(draft, CATALOG)).toEqual({
			type: "group",
			field: "type",
		});
	});

	it("asks for a label group when Soort or Risico has none chosen", () => {
		const draft: SourceDraft = {
			...SAVED,
			fields: { ...SAVED.fields, type: { labelGroup: "" } },
		};
		expect(draftProblem(draft, CATALOG)).toEqual({
			type: "group",
			field: "type",
		});
		expect(
			draftProblem(
				{ ...SAVED, fields: { risk: { labelGroup: " " } } },
				undefined,
			),
		).toEqual({ type: "group", field: "risk" });
		expect(
			missingGroups({
				...SAVED,
				fields: { type: { labelGroup: "" }, risk: { labelGroup: "" } },
			}),
		).toEqual(["type", "risk"]);
		expect(
			missingGroups({ ...SAVED, fields: { type: { labelGroup: "g" } } }),
		).toEqual([]);
	});

	it("checks no ids without a catalog", () => {
		const draft = { ...SAVED, filter: { labels: ["lbl_gone"] } };
		expect(draftProblems(draft, undefined)).toEqual([]);
	});
});
