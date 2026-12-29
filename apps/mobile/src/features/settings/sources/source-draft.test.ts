import { PHONE_MESSAGES } from "@helm/core/messages";
import { cleanDraft, goneValues } from "@helm/core/source-draft";
import {
	SOURCE_EXAMPLES,
	SOURCE_MAX_ISSUES,
	type SourceDraft,
	type SourceTest,
	type SourceView,
} from "@helm/core/sources";
import { describe, expect, it } from "vitest";
import { FAKE_CATALOG } from "../../../data/fake-fixtures";
import {
	blankDraft,
	catalogCopy,
	exampleDraft,
	failureCopy,
	failureText,
	moreCount,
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

	it("sends a trimmed rule and drops unsure for Nieuw", () => {
		const draft = withSection(
			{ ...sourceDraft(saved), name: "  Bugs  " },
			"new",
		);
		expect(draft.unsure).toEqual({ labels: ["lbl_twijfel"] });
		const rule = cleanDraft(draft);
		expect(rule.name).toBe("Bugs");
		expect(rule.section).toBe("new");
		expect(rule.unsure).toBeUndefined();
		expect(cleanDraft(withSection(draft, "triaged")).unsure).toEqual({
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
		expect(testFailure(serverError("providerRateLimited"))).toBe("rateLimited");
		expect(testFailure(new Error("network"))).toBe("failed");
		expect(failureCopy("rateLimited")).toEqual([
			"rateLimitedTitle",
			"rateLimitedBody",
		]);
		expect(catalogCopy("invalid")).toEqual(["failedTitle", "failedBody"]);
		expect(failureText(t, new Error("boom"), "fallback")).toBe("fallback");
		expect(failureText(t, serverError("notFound"), "fallback")).toBe(
			t.serverErrors.notFound,
		);
	});
});
