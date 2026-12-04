import { PHONE_MESSAGES } from "@helm/core/messages";
import {
	SOURCE_EXAMPLES,
	SOURCE_LIMITS,
	SOURCE_MAX_ISSUES,
	type SourceDraft,
	type SourceTest,
	type SourceView,
} from "@helm/core/sources";
import { describe, expect, it } from "vitest";
import { FAKE_CATALOG } from "../../../data/fake-fixtures";
import {
	ageHours,
	ageParts,
	blankDraft,
	changedFields,
	draftProblem,
	exampleDraft,
	failureText,
	goneValues,
	isDirty,
	missingGroups,
	moreCount,
	saveDraft,
	sourceDraft,
	testFailure,
	testGroups,
	testOutcome,
	withSection,
} from "./source-draft";

const t = PHONE_MESSAGES.nl;
const serverError = (code: string) =>
	Object.assign(new Error(code), { data: { code } });

const saved: SourceView = {
	id: "src_1",
	connectionId: "c_linear",
	name: "Triaged this week",
	enabled: true,
	section: "triaged",
	filter: { team: "team_app", labels: ["lbl_design"] },
	unsure: { labels: ["lbl_twijfel"] },
	fields: { app: { from: "project" } },
	openCount: 3,
	createdAt: 1,
};

describe("source draft", () => {
	it("starts blank, from an example, or as a copy of the saved source", () => {
		expect(blankDraft()).toMatchObject({
			name: "",
			section: "new",
			filter: {},
		});
		const example = SOURCE_EXAMPLES[0];
		if (!example) throw new Error("no examples");
		const draft = exampleDraft(example, "Example");
		expect(draft.section).toBe(example.section);
		expect(draft.filter).toEqual(example.filter);
		expect(draft.filter).not.toBe(example.filter);

		const copy = sourceDraft(saved);
		copy.filter.labels?.push("lbl_more");
		expect(saved.filter.labels).toEqual(["lbl_design"]);
	});

	it("is clean until a field changes, ignoring empty values", () => {
		const initial = sourceDraft(saved);
		const same: SourceDraft = {
			...initial,
			name: `${initial.name}  `,
			filter: { ...initial.filter, excludeLabels: [], project: undefined },
		};
		expect(isDirty(initial, same)).toBe(false);

		const changed: SourceDraft = {
			...initial,
			name: "Other",
			filter: { ...initial.filter, labels: ["lbl_blocked"] },
		};
		expect(changedFields(initial, changed)).toEqual(["name", "labels"]);
	});

	it("sends a trimmed rule and drops unsure for Nieuw", () => {
		const draft = withSection(
			{ ...sourceDraft(saved), name: "  Bugs  " },
			"new",
		);
		expect(draft.unsure).toEqual({ labels: ["lbl_twijfel"] });
		const rule = saveDraft(draft);
		expect(rule.name).toBe("Bugs");
		expect(rule.section).toBe("new");
		expect(rule.unsure).toBeUndefined();
		expect(saveDraft(withSection(draft, "triaged")).unsure).toEqual({
			labels: ["lbl_twijfel"],
		});
	});

	it("finds values the provider no longer has", () => {
		const draft: SourceDraft = {
			...sourceDraft(saved),
			filter: { team: "team_gone", labels: ["lbl_design", "lbl_gone"] },
		};
		expect(goneValues(draft, undefined)).toEqual([]);
		expect(goneValues(draft, FAKE_CATALOG)).toEqual([
			{ field: "team", kind: "team", id: "team_gone" },
			{ field: "labels", kind: "label", id: "lbl_gone" },
		]);
	});

	it("checks label groups and plain labels apart", () => {
		const draft: SourceDraft = {
			...sourceDraft(saved),
			section: "triaged",
			filter: { labels: ["lbl_group_type"] },
			unsure: { labels: ["lbl_group_risk"] },
			fields: {
				type: { labelGroup: "lbl_design" },
				risk: { labelGroup: "lbl_group_risk" },
			},
		};
		expect(goneValues(draft, FAKE_CATALOG)).toEqual([
			{ field: "labels", kind: "label", id: "lbl_group_type" },
			{ field: "unsure", kind: "label", id: "lbl_group_risk" },
			{ field: "type", kind: "label", id: "lbl_design" },
		]);
		expect(draftProblem(draft, FAKE_CATALOG)).toMatchObject({
			type: "gone",
			value: { field: "labels", id: "lbl_group_type" },
		});
	});

	it("refuses in form order: name, gone values, then the prefix", () => {
		const draft = sourceDraft(saved);
		expect(draftProblem({ ...draft, name: " " }, FAKE_CATALOG)).toEqual({
			type: "name",
		});
		expect(
			draftProblem(
				{ ...draft, filter: { ...draft.filter, project: "prj_gone" } },
				FAKE_CATALOG,
			),
		).toMatchObject({ type: "gone", value: { field: "project" } });
		expect(
			draftProblem(
				{ ...draft, fields: { app: { from: "labelPrefix", prefix: " " } } },
				FAKE_CATALOG,
			),
		).toEqual({ type: "prefix" });
		expect(draftProblem(draft, FAKE_CATALOG)).toBeNull();
	});

	it("asks for a label group when Soort or Risico has none chosen", () => {
		const draft = sourceDraft(saved);
		expect(
			draftProblem(
				{ ...draft, fields: { ...draft.fields, type: { labelGroup: "" } } },
				FAKE_CATALOG,
			),
		).toEqual({ type: "group", field: "type" });
		expect(
			draftProblem(
				{ ...draft, fields: { ...draft.fields, risk: { labelGroup: " " } } },
				undefined,
			),
		).toEqual({ type: "group", field: "risk" });
	});

	it("names every row still without its label group, for the rows' errors", () => {
		const draft = sourceDraft(saved);
		expect(
			missingGroups({
				...draft,
				fields: {
					...draft.fields,
					type: { labelGroup: "" },
					risk: { labelGroup: "" },
				},
			}),
		).toEqual(["type", "risk"]);
		expect(
			missingGroups({
				...draft,
				fields: { ...draft.fields, type: { labelGroup: "g" }, risk: undefined },
			}),
		).toEqual([]);
	});

	it("reads the time rule in whole days or hours", () => {
		expect(ageParts(168)).toEqual({ amount: 7, unit: "days" });
		expect(ageParts(36)).toEqual({ amount: 36, unit: "hours" });
		expect(ageHours("7", "days", SOURCE_LIMITS.ageHours)).toBe(168);
		expect(ageHours("12", "hours", SOURCE_LIMITS.ageHours)).toBe(12);
		expect(ageHours("0", "hours", SOURCE_LIMITS.ageHours)).toBeNull();
		expect(ageHours("1.5", "days", SOURCE_LIMITS.ageHours)).toBeNull();
		expect(ageHours("", "days", SOURCE_LIMITS.ageHours)).toBeNull();
		expect(
			ageHours(
				String(SOURCE_LIMITS.ageHours + 1),
				"hours",
				SOURCE_LIMITS.ageHours,
			),
		).toBeNull();
	});
});

describe("source test", () => {
	const row = (key: string, uncertainty?: string) => ({
		key,
		title: key,
		uncertainty,
	});
	const test = (total: number, rows = [row("A-1", "label:x"), row("A-2")]) =>
		({ total, unsure: 1, rows }) as unknown as SourceTest;

	it("groups unsure rows first for Triaged, all rows for Nieuw", () => {
		expect(
			testGroups(test(2), "triaged").map((group) => [
				group.key,
				group.rows.map((r) => r.key),
			]),
		).toEqual([
			["unsure", ["A-1"]],
			["triaged", ["A-2"]],
		]);
		expect(testGroups(test(2), "new").map((group) => group.key)).toEqual([
			"new",
		]);
	});

	it("tells nothing, too broad and results apart", () => {
		expect(testOutcome(test(0, []))).toBe("none");
		expect(testOutcome(test(SOURCE_MAX_ISSUES + 1))).toBe("broad");
		expect(testOutcome(test(SOURCE_MAX_ISSUES))).toBe("results");
		expect(moreCount(test(31))).toBe(29);
	});

	it("words failures by code, never raw server text", () => {
		expect(testFailure(serverError("providerRevoked"))).toBe("revoked");
		expect(testFailure(serverError("invalidInput"))).toBe("invalid");
		expect(testFailure(new Error("network"))).toBe("failed");
		expect(failureText(t, new Error("boom"), "fallback")).toBe("fallback");
		expect(failureText(t, serverError("notFound"), "fallback")).toBe(
			t.serverErrors.notFound,
		);
	});
});
