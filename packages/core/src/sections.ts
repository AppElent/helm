/**
 * Helm's fixed section list (designs/helm_final.md, "Sections"), shared by
 * web, Convex and mobile. Keys are stable identifiers; labels live in the
 * message catalog.
 */
import { SECTIONS, type Section } from "./model.ts";

export const SECTION_KEYS = SECTIONS;
export type SectionKey = Section;

export const SECTION_GROUPS = [
	{
		key: "decide",
		sections: ["design", "merge", "release", "choice", "feedback"],
	},
	{ key: "do", sections: ["test", "hands"] },
	{ key: "review", sections: ["new", "triaged"] },
] as const satisfies readonly {
	key: string;
	sections: readonly SectionKey[];
}[];

export type SectionGroupKey = (typeof SECTION_GROUPS)[number]["key"];

/** SF Symbols per section (iOS); the web maps the same keys to Lucide. */
export const SECTION_SYMBOLS = {
	design: "pencil.and.ruler",
	merge: "arrow.triangle.merge",
	release: "arrow.up.to.line",
	choice: "signpost.right",
	feedback: "text.bubble",
	test: "flask",
	hands: "wrench.adjustable",
	new: "tray",
	triaged: "checklist",
} as const satisfies Record<SectionKey, string>;

/** Sections whose rows never answer in one tap: the row opens the item. */
const NO_ONE_TAP: ReadonlySet<SectionKey> = new Set([
	"design",
	"release",
	"hands",
]);

/** Answers that need a recent confirmation (Face ID on iOS, re-verification on web). */
const CONFIRM: ReadonlySet<SectionKey> = new Set(["merge", "release"]);

/**
 * Nieuw and Triaged answers write fields directly in the issue ("Velden
 * direct in het issue"): no route applies, so the answer has no deliveries.
 */
const FIELDS_DIRECT: ReadonlySet<SectionKey> = new Set(["new", "triaged"]);

/** Sections that show `~{estimateMinutes} min` in the row meta. */
const ESTIMATE: ReadonlySet<SectionKey> = new Set(["hands", "test"]);

export function allowsOneTap(section: SectionKey): boolean {
	return !NO_ONE_TAP.has(section);
}

export function needsConfirmationSection(section: SectionKey): boolean {
	return CONFIRM.has(section);
}

export function writesFieldsDirectly(section: SectionKey): boolean {
	return FIELDS_DIRECT.has(section);
}

export function showsEstimate(section: SectionKey): boolean {
	return ESTIMATE.has(section);
}

export function isSectionKey(value: unknown): value is SectionKey {
	return (SECTION_KEYS as readonly unknown[]).includes(value);
}
