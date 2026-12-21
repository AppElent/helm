import {
	failingSource,
	failingSourceKey,
	type SourceCatalog,
	type SourceView,
} from "@helm/core/sources";
import { describe, expect, it } from "vitest";
import {
	blankForm,
	changedFields,
	formFromExample,
	formFromSource,
	isDirty,
	stateOptions,
	toSourceDraft,
	validate,
} from "./form";

const CATALOG: SourceCatalog = {
	viewerId: "u-1",
	teams: [{ id: "t-1", key: "APP", name: "AppElent" }],
	projects: [{ id: "p-1", name: "Helm" }],
	labels: [
		{ id: "l-bug", name: "Bug", color: "#f00", isGroup: false },
		{ id: "g-type", name: "Type", color: "#999", isGroup: true },
		{
			id: "l-chore",
			name: "chore",
			color: "#999",
			isGroup: false,
			parentId: "g-type",
		},
		{
			id: "l-ops",
			name: "ops",
			color: "#999",
			isGroup: false,
			teamId: "t-2",
		},
	],
	states: [
		{ id: "st-todo", name: "Todo", type: "unstarted", teamId: "t-1" },
		{ id: "st-other", name: "Todo", type: "unstarted", teamId: "t-2" },
	],
	users: [{ id: "u-1", name: "Eric" }],
};

const SOURCE: SourceView = {
	id: "s1",
	connectionId: "c1",
	name: "Onlangs getriaged",
	enabled: true,
	section: "triaged",
	filter: {
		team: "t-1",
		labels: ["l-bug"],
		states: ["type:started"],
		age: { field: "updated", op: "within", hours: 7 * 24 },
	},
	unsure: { missing: ["priority"] },
	fields: { app: { from: "labelPrefix", prefix: "app:" } },
	openCount: 3,
	createdAt: 0,
};

describe("form ↔ SourceDraft", () => {
	it("round-trips a stored source", () => {
		const draft = toSourceDraft(formFromSource(SOURCE));
		expect(draft).toEqual({
			name: "Onlangs getriaged",
			enabled: true,
			section: "triaged",
			filter: SOURCE.filter,
			unsure: { missing: ["priority"] },
			fields: {
				app: { from: "labelPrefix", prefix: "app:" },
				type: undefined,
				risk: undefined,
			},
		});
	});

	it("shows whole days as days and the rest as hours", () => {
		expect(formFromSource(SOURCE)).toMatchObject({
			ageAmount: "7",
			ageUnit: "days",
		});
		const hourly = formFromSource({
			...SOURCE,
			filter: { age: { field: "created", op: "olderThan", hours: 30 } },
		});
		expect(hourly).toMatchObject({ ageAmount: "30", ageUnit: "hours" });
		expect(toSourceDraft(hourly).filter.age?.hours).toBe(30);
	});

	it("keeps Twijfel in the form for Nieuw but never sends it", () => {
		const form = { ...formFromSource(SOURCE), section: "new" as const };
		expect(form.unsureMissing).toEqual(["priority"]);
		expect(toSourceDraft(form).unsure).toBeUndefined();
		expect(toSourceDraft({ ...form, section: "triaged" }).unsure).toEqual({
			missing: ["priority"],
		});
	});

	it("drops an unticked Twijfel rule and empty filter fields", () => {
		const form = {
			...formFromSource(SOURCE),
			unsureMissingOn: false,
			labels: [],
			team: "",
		};
		const draft = toSourceDraft(form);
		expect(draft.unsure).toBeUndefined();
		expect(draft.filter).not.toHaveProperty("labels");
		expect(draft.filter).not.toHaveProperty("team");
	});

	it("prefills an example with its name, and a blank form otherwise", () => {
		const form = formFromExample("myOpen", () => "Mijn open issues");
		expect(form).toMatchObject({
			name: "Mijn open issues",
			section: "triaged",
			assignee: "me",
			states: ["type:backlog", "type:unstarted", "type:started"],
		});
		expect(formFromExample(undefined, () => "x")).toEqual(blankForm());
	});
});

describe("dirty", () => {
	it("is clean as opened and names the changed fields in form order", () => {
		const initial = formFromSource(SOURCE);
		expect(isDirty(initial, { ...initial })).toBe(false);
		const changed = {
			...initial,
			ageAmount: "14",
			unsureLabelOn: true,
			unsureLabels: ["l-bug"],
		};
		expect(changedFields(initial, changed)).toEqual(["time", "unsureLabels"]);
	});

	it("ignores whitespace around the name and Twijfel edits while in Nieuw", () => {
		const initial = { ...formFromSource(SOURCE), section: "new" as const };
		expect(
			isDirty(initial, {
				...initial,
				name: ` ${initial.name} `,
				unsureMissing: [],
			}),
		).toBe(false);
	});

	it("counts the same span in other units as a change (7 dagen to 168 uur)", () => {
		const initial = formFromSource(SOURCE);
		const changed = { ...initial, ageAmount: "168", ageUnit: "hours" as const };
		expect(toSourceDraft(changed).filter.age).toEqual(
			toSourceDraft(initial).filter.age,
		);
		expect(isDirty(initial, changed)).toBe(true);
		expect(changedFields(initial, changed)).toEqual(["time"]);
	});

	it("stays dirty and shows the time problem when the amount is cleared", () => {
		const initial = formFromSource(SOURCE);
		const cleared = { ...initial, ageAmount: "" };
		expect(isDirty(initial, cleared)).toBe(true);
		expect(validate(cleared, CATALOG)).toEqual([
			{ field: "time", kind: "hours" },
		]);
	});
});

describe("validate", () => {
	it("asks for a name first", () => {
		const problems = validate({ ...blankForm(), states: ["x"] }, CATALOG);
		expect(problems[0]).toEqual({ field: "name", kind: "name" });
	});

	it("marks ids the catalog no longer has, in form order", () => {
		const form = {
			...formFromSource(SOURCE),
			project: "p-gone",
			labels: ["l-bug", "l-gone"],
			states: ["type:started", "st-gone"],
			assignee: "u-gone",
			typeOn: true,
			typeGroup: "l-bug",
		};
		expect(validate(form, CATALOG)).toEqual([
			{ field: "project", kind: "gone", ids: ["p-gone"], what: "project" },
			{ field: "labels", kind: "gone", ids: ["l-gone"], what: "label" },
			{ field: "states", kind: "gone", ids: ["st-gone"], what: "state" },
			{ field: "assignee", kind: "gone", ids: ["u-gone"], what: "user" },
			{ field: "type", kind: "gone", ids: ["l-bug"], what: "label" },
		]);
	});

	it("checks no ids without a catalog, but still the name, time and prefix", () => {
		const form = {
			...blankForm(),
			labels: ["l-gone"],
			ageField: "created" as const,
			ageAmount: "0",
			appFrom: "labelPrefix" as const,
		};
		expect(validate(form, undefined).map((p) => p.field)).toEqual([
			"name",
			"time",
			"app",
		]);
	});

	it("passes a valid form", () => {
		expect(validate(formFromSource(SOURCE), CATALOG)).toEqual([]);
	});

	it("asks for a label group when Soort or Risico is Labelgroep without one", () => {
		const form = {
			...formFromSource(SOURCE),
			typeOn: true,
			typeGroup: "",
			riskOn: true,
			riskGroup: "",
		};
		expect(validate(form, undefined)).toEqual([
			{ field: "type", kind: "group" },
			{ field: "risk", kind: "group" },
		]);
		expect(changedFields(formFromSource(SOURCE), form)).toEqual(
			expect.arrayContaining(["type", "risk"]),
		);
	});

	it("saves Niet tonen when Labelgroep is switched off, and keeps no group", () => {
		const form = { ...blankForm(), name: "x", typeOn: false, typeGroup: "g" };
		expect(validate(form, CATALOG)).toEqual([]);
		expect(toSourceDraft(form).fields?.type).toBeUndefined();
		expect(toSourceDraft({ ...form, typeOn: true }).fields?.type).toEqual({
			labelGroup: "g",
		});
	});
});

describe("stateOptions", () => {
	it("offers state types with Alle teams", () => {
		expect(stateOptions(CATALOG, "").map((o) => o.value)).toEqual([
			"type:triage",
			"type:backlog",
			"type:unstarted",
			"type:started",
			"type:completed",
			"type:canceled",
		]);
	});

	it("offers the team's own states first, then the types", () => {
		const values = stateOptions(CATALOG, "t-1").map((o) => o.value);
		expect(values[0]).toBe("st-todo");
		expect(values).not.toContain("st-other");
		expect(values).toContain("type:triage");
	});
});

describe("banner and empty section", () => {
	const failing: SourceView = {
		...SOURCE,
		id: "s2",
		lastError: "unreachable",
	};

	it("names the first enabled failing source that was not hidden", () => {
		const off = { ...failing, id: "s0", enabled: false };
		expect(failingSource([SOURCE, off, failing], [])?.id).toBe("s2");
		expect(
			failingSource([failing], [failingSourceKey(failing)]),
		).toBeUndefined();
		const other = { ...failing, lastError: "revoked" as const };
		expect(failingSource([other], [failingSourceKey(failing)])?.id).toBe("s2");
	});
});
