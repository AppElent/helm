import { type InboxRow, issueInNow, rowSection } from "@helm/core/inbox";
import type { SectionKey } from "@helm/core/view";
import type { HelmSnapshot } from "../../lib/helm";

/** Where a list comes from: Nu, or one section. */
export type ListSource = "now" | SectionKey;

export function isListSource(value: unknown): value is ListSource {
	return (
		value === "now" ||
		value === "design" ||
		value === "merge" ||
		value === "release" ||
		value === "choice" ||
		value === "feedback" ||
		value === "test" ||
		value === "hands" ||
		value === "new" ||
		value === "triaged"
	);
}

/**
 * The rows of Nu (every open item, Nieuw issues and unsure Triaged issues)
 * or of one section, without hidden sections.
 */
export function rowsFor(
	snapshot: HelmSnapshot,
	source: ListSource,
): InboxRow[] {
	const hidden = snapshot.settings.hiddenSections;
	const items: InboxRow[] = snapshot.items.map((item) => ({
		type: "item",
		id: item.id,
		item,
	}));
	const issues: InboxRow[] = (snapshot.issues ?? []).map((issue) => ({
		type: "issue",
		id: issue.id,
		issue,
	}));
	if (source === "now") {
		return [
			...items,
			...issues.filter((row) => row.type === "issue" && issueInNow(row.issue)),
		].filter((row) => !hidden.includes(rowSection(row)));
	}
	if (source === "new" || source === "triaged") {
		return issues.filter((row) => rowSection(row) === source);
	}
	return items.filter((row) => rowSection(row) === source);
}

/** Open counts per section for the sidebar; Triaged counts its unsure issues. */
export function sectionCounts(
	snapshot: HelmSnapshot,
): Record<SectionKey, number> {
	const counts = {
		design: 0,
		merge: 0,
		release: 0,
		choice: 0,
		feedback: 0,
		test: 0,
		hands: 0,
		new: 0,
		triaged: 0,
	} satisfies Record<SectionKey, number>;
	for (const item of snapshot.items) counts[item.section] += 1;
	for (const issue of snapshot.issues ?? []) {
		if (issue.scope === "new") counts.new += 1;
		else if (issue.unsure) counts.triaged += 1;
	}
	return counts;
}

export function appsIn(rows: InboxRow[]): string[] {
	const apps = new Set<string>();
	for (const row of rows) {
		const app = row.type === "item" ? row.item.app : row.issue.app;
		if (app) apps.add(app);
	}
	return [...apps].sort();
}
