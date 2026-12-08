import { PHONE_MESSAGES } from "@helm/core/messages";
import { draftProblem, isDirty, missingGroups } from "@helm/core/source-draft";
import { type SourceDraft, STATE_TYPE_PREFIX } from "@helm/core/sources";
import { describe, expect, it } from "vitest";
import { FAKE_CATALOG } from "../../../data/fake-fixtures";
import { blankDraft } from "./source-draft";
import {
	GROUP_NOT_CHOSEN,
	isMulti,
	isPickerField,
	pickerOptions,
	pickerSummary,
	pickerValues,
	timeSummary,
	withPickerValues,
} from "./source-picker-options";

const t = PHONE_MESSAGES.en;
const ids = (draft: SourceDraft, field: Parameters<typeof pickerOptions>[1]) =>
	pickerOptions(t, field, draft, FAKE_CATALOG).map((option) => option.id);

describe("source pickers", () => {
	it("accepts only known fields from the route", () => {
		expect(isPickerField("labels")).toBe(true);
		expect(isPickerField("nope")).toBe(false);
		expect(isPickerField(undefined)).toBe(false);
		expect(isMulti("states")).toBe(true);
		expect(isMulti("team")).toBe(false);
	});

	it("offers state types across teams and a team's own states", () => {
		const draft = blankDraft();
		expect(
			ids(draft, "states").every((id) => id.startsWith(STATE_TYPE_PREFIX)),
		).toBe(true);
		const withTeam = withPickerValues("team", draft, ["team_app"]);
		expect(ids(withTeam, "states")).toContain("st_todo");
		expect(ids(withTeam, "states")).not.toContain("st_ops_todo");
	});

	it("leaves the viewer out of people, who is 'me' already", () => {
		const people = ids(blankDraft(), "assignee");
		expect(people.slice(0, 3)).toEqual(["", "me", "none"]);
		expect(people).not.toContain(FAKE_CATALOG.viewerId);
		expect(people).toContain("usr_openbot");
	});

	it("offers label groups for type and risk, labels without groups", () => {
		expect(ids(blankDraft(), "type")).toContain("lbl_group_type");
		expect(ids(blankDraft(), "labels")).not.toContain("lbl_group_type");
	});

	it("drops the old team's states but keeps state types", () => {
		const draft = withPickerValues(
			"states",
			withPickerValues("team", blankDraft(), ["team_app"]),
			["st_todo", `${STATE_TYPE_PREFIX}started`],
		);
		const moved = withPickerValues("team", draft, ["team_ops"]);
		expect(pickerValues("states", moved)).toEqual([
			`${STATE_TYPE_PREFIX}started`,
		]);
		const same = withPickerValues("team", draft, ["team_app"]);
		expect(pickerValues("states", same)).toEqual(pickerValues("states", draft));
	});

	it("writes values back and clears them with an empty choice", () => {
		let draft = withPickerValues("labels", blankDraft(), ["lbl_design"]);
		expect(draft.filter.labels).toEqual(["lbl_design"]);
		draft = withPickerValues("labels", draft, []);
		expect(draft.filter.labels).toBeUndefined();

		draft = withPickerValues("unsureMissing", draft, ["project", "priority"]);
		// Kept in the order the reasons show.
		expect(pickerValues("unsureMissing", draft)).toEqual([
			"priority",
			"project",
		]);

		draft = withPickerValues("app", draft, ["labelPrefix"]);
		expect(draft.fields?.app).toEqual({ from: "labelPrefix", prefix: "" });
		draft = withPickerValues("type", draft, ["lbl_group_type"]);
		expect(draft.fields?.type).toEqual({ labelGroup: "lbl_group_type" });
		draft = withPickerValues("type", draft, [""]);
		expect(draft.fields?.type).toBeUndefined();
	});

	it("lets Soort and Risico be Labelgroep before a group is chosen", () => {
		expect(ids(blankDraft(), "risk").slice(0, 2)).toEqual([
			"",
			GROUP_NOT_CHOSEN,
		]);
		const draft = withPickerValues("risk", blankDraft(), [GROUP_NOT_CHOSEN]);
		// An empty group: "Bewaar" refuses it with "Kies een labelgroep.".
		expect(draft.fields?.risk).toEqual({ labelGroup: "" });
		expect(pickerValues("risk", draft)).toEqual([GROUP_NOT_CHOSEN]);
		expect(pickerSummary(t, "risk", draft, FAKE_CATALOG)).toBe(
			`${t.sources.form.labelGroup} …`,
		);
		expect(missingGroups(draft)).toEqual(["risk"]);
		// Bewaar turns on, so its check can say so (only change on the form).
		expect(isDirty(blankDraft(), draft)).toBe(true);
		expect(
			draftProblem({ ...draft, name: "Bron" }, FAKE_CATALOG),
		).toMatchObject({
			type: "group",
			field: "risk",
		});
	});

	it("summarises a row with names, or what empty means", () => {
		const draft = blankDraft();
		expect(pickerSummary(t, "team", draft, FAKE_CATALOG)).toBe(
			t.sources.form.allTeams,
		);
		expect(pickerSummary(t, "states", draft, FAKE_CATALOG)).toBe(
			t.sourcesPhone.openStates,
		);
		const named = withPickerValues("team", draft, ["team_app"]);
		expect(pickerSummary(t, "team", named, FAKE_CATALOG)).toBe("AppElent");
		const gone = withPickerValues("labels", draft, ["lbl_gone"]);
		expect(pickerSummary(t, "labels", gone, FAKE_CATALOG)).toBe("lbl_gone");
		expect(pickerSummary(t, "labels", gone, undefined)).toBe(
			t.sources.rule.unknown,
		);
	});

	it("always reads App from somewhere, Project when unset", () => {
		// The server reads App from the project when the rule names nothing,
		// so the picker offers no "hide" choice (as on web).
		expect(ids(blankDraft(), "app")).toEqual([
			"project",
			"team",
			"labelPrefix",
		]);
		const unset: SourceDraft = { ...blankDraft(), fields: {} };
		expect(pickerValues("app", unset)).toEqual(["project"]);
		expect(pickerSummary(t, "app", unset, FAKE_CATALOG)).toBe(
			t.sources.form.appFrom.project,
		);
	});

	it("summarises the time rule", () => {
		const draft = blankDraft();
		expect(timeSummary(t, draft)).toBe(t.sources.form.noTime);
		const week: SourceDraft = {
			...draft,
			filter: { age: { field: "updated", op: "within", hours: 168 } },
		};
		expect(timeSummary(t, week)).toContain(t.sources.form.updated);
		expect(timeSummary(t, week)).toContain(t.sources.form.within);
	});
});
