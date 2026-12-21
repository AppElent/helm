import {
	type InboxLane,
	type InboxRow,
	inboxLane,
	issueInNow,
	rowSection,
} from "@helm/core/inbox";
import type { SectionKey } from "@helm/core/view";
import type { HelmSnapshot } from "../../lib/helm";

/** Where a list comes from: Nu, or one section. */
export type ListSource = InboxLane | SectionKey;

export function isInbox(source: ListSource): source is InboxLane {
	return source === "now" || source === "actions";
}
export function isListSource(value: unknown): value is ListSource {
	return (
		value === "now" ||
		value === "actions" ||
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

/** Primary lists contain open requests. Source records stay on their own routes. */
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
	if (isInbox(source)) {
		const requests = items.filter(
			(row) =>
				row.type === "item" &&
				row.item.status === "open" &&
				inboxLane(row.item.section) === source,
		);
		const questions =
			source === "now"
				? issues.filter((row) => row.type === "issue" && issueInNow(row.issue))
				: [];
		return [...requests, ...questions].filter(
			(row) => !hidden.includes(rowSection(row)),
		);
	}
	if (source === "new" || source === "triaged") {
		return issues.filter((row) => rowSection(row) === source);
	}
	return items.filter((row) => rowSection(row) === source);
}

export function appsIn(rows: InboxRow[]): string[] {
	const apps = new Set<string>();
	for (const row of rows) {
		const app = row.type === "item" ? row.item.app : row.issue.app;
		if (app) apps.add(app);
	}
	return [...apps].sort();
}
