import { serverErrorCode } from "@helm/core/errors";
import {
	SOURCE_EXAMPLES,
	SOURCE_MAX_ISSUES,
	type SourceAge,
	type SourceDraft,
	type SourceExample,
	type SourceSection,
	type SourceTest,
	type SourceTestRow,
	type SourceView,
} from "@helm/core/sources";
import type { Messages } from "../../../i18n";

/**
 * The source form's draft (V5): where it starts, and how the test sheet
 * reads a result. What "Bewaar" sends, whether the draft changed and what
 * is wrong with it are the shared rules in `@helm/core/source-draft`.
 */

/** A deep copy; the draft never shares objects with saved data. */
function clone<T>(value: T): T {
	return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

/** A new empty source: Nieuw, every open issue, App from the project. */
export function blankDraft(): SourceDraft {
	return {
		name: "",
		enabled: true,
		section: "new",
		filter: {},
		fields: { app: { from: "project" } },
	};
}

/** An example prefills the form only (W7b); its name is in the catalog. */
export function exampleDraft(
	example: SourceExample,
	name: string,
): SourceDraft {
	return {
		name,
		enabled: true,
		section: example.section,
		filter: clone(example.filter),
		unsure: example.unsure && clone(example.unsure),
		fields: { app: { from: "project" } },
	};
}

export function exampleByKey(key: string | undefined) {
	return SOURCE_EXAMPLES.find((example) => example.key === key);
}

export function sourceDraft(source: SourceView): SourceDraft {
	return {
		name: source.name,
		enabled: source.enabled,
		section: source.section,
		filter: clone(source.filter),
		unsure: source.unsure && clone(source.unsure),
		fields: source.fields && clone(source.fields),
	};
}

/** Switching to Nieuw keeps the unsure rule in the draft; save drops it. */
export function withSection(
	draft: SourceDraft,
	section: SourceSection,
): SourceDraft {
	return { ...draft, section };
}

export const DEFAULT_AGE: SourceAge = {
	field: "created",
	op: "within",
	hours: 24,
};

/** V6: unsure rows first ("Twijfel · komt in Nu"), then the rest. */
export function testGroups(
	test: SourceTest,
	section: SourceSection,
): { key: "unsure" | "triaged" | "new"; rows: SourceTestRow[] }[] {
	const unsure = test.rows.filter((row) => row.uncertainty);
	const rest = test.rows.filter((row) => !row.uncertainty);
	return [
		{ key: "unsure" as const, rows: section === "triaged" ? unsure : [] },
		{
			key: section === "triaged" ? ("triaged" as const) : ("new" as const),
			rows: section === "triaged" ? rest : test.rows,
		},
	].filter((group) => group.rows.length > 0);
}

/** Which result state the test sheet shows. */
export function testOutcome(test: SourceTest): "none" | "broad" | "results" {
	if (test.total === 0) return "none";
	return test.total > SOURCE_MAX_ISSUES ? "broad" : "results";
}

/** Matching issues the sheet does not list. */
export function moreCount(test: SourceTest): number {
	return Math.max(0, test.total - test.rows.length);
}

export type TestFailure = "revoked" | "invalid" | "rateLimited" | "failed";

/**
 * How a failed test reads (W9d): revoked asks to reconnect; Linear asking
 * Helm to wait says so instead of "not responding" (APP-2203).
 */
export function testFailure(caught: unknown): TestFailure {
	const code = serverErrorCode(caught);
	if (code === "providerRevoked") return "revoked";
	if (code === "invalidInput") return "invalid";
	if (code === "providerRateLimited") return "rateLimited";
	return "failed";
}

/** The test copy keys (title, body) for a failure. */
export function failureCopy(
	failure: TestFailure,
): readonly [TestCopyKey, TestCopyKey] {
	return FAILURE_COPY[failure];
}

/** The pickers' failure copy: an invalid rule cannot fail a catalog read. */
export function catalogCopy(
	failure: TestFailure,
): readonly [TestCopyKey, TestCopyKey] {
	return failureCopy(failure === "invalid" ? "failed" : failure);
}

type TestCopyKey = keyof Messages["sources"]["test"];

const FAILURE_COPY = {
	revoked: ["revokedTitle", "revokedBody"],
	invalid: ["invalidTitle", "invalidBody"],
	rateLimited: ["rateLimitedTitle", "rateLimitedBody"],
	failed: ["failedTitle", "failedBody"],
} as const satisfies Record<TestFailure, readonly [TestCopyKey, TestCopyKey]>;

/** A known server code's message, else the fallback; never raw server text. */
export function failureText(
	t: Pick<Messages, "serverErrors">,
	caught: unknown,
	fallback: string,
): string {
	const code = serverErrorCode(caught);
	return code ? t.serverErrors[code] : fallback;
}
