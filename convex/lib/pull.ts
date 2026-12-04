/**
 * How a pulled issue becomes an `items` row (APP-1096, "Sync behaviour" in
 * designs/sources/sources_final.md). Pure, so it is tested without Linear.
 */
import { LIMITS, type Tier } from "@helm/core/model";
import {
	type IssuePriority,
	type PulledIssueFields,
	type SourceFields,
	type SourceUnsure,
	UNSURE_MISSING,
	type UnsureReason,
	unsureCode,
} from "@helm/core/sources";
import type { LinearIssue } from "./linear";

/** What a sync writes for one issue; the mutation adds owner and bookkeeping. */
export type PulledRow = {
	/** The provider's stable id (`origin.externalId`). */
	externalId: string;
	/** The id people say: `ENG-12`. */
	key: string;
	url: string;
	title: string;
	app?: string;
	tier?: Tier;
	uncertainty?: string;
	issue: PulledIssueFields;
	sourceCreatedAt: number;
};

const PRIORITIES: Record<number, IssuePriority> = {
	1: "urgent",
	2: "high",
	3: "medium",
	4: "low",
};

/** Helm's priority as Linear's number, for an edit: the inverse of the read. */
export const PRIORITY_NUMBERS: Record<IssuePriority, number> = {
	urgent: 1,
	high: 2,
	medium: 3,
	low: 4,
};

/** Risk label names, in both languages, to a tier. */
export function riskTier(name: string): Tier | undefined {
	const n = name.trim().toLowerCase();
	if (/\b(low|laag)\b/.test(n)) return "low";
	if (/\b(med|medium|midden|middel)\b/.test(n)) return "med";
	if (/\b(high|hoog)\b/.test(n)) return "high";
	return undefined;
}

function capitalize(value: string): string {
	return value.charAt(0).toUpperCase() + value.slice(1);
}

/** The App a prefix label names: `app:helm` with prefix `app:` is "Helm". */
export function prefixLabelApp(
	name: string,
	prefix: string,
): string | undefined {
	const lower = prefix.trim().toLowerCase();
	if (!lower || !name.toLowerCase().startsWith(lower)) return undefined;
	const rest = name.slice(lower.length).trim();
	return rest ? capitalize(rest) : undefined;
}

function appOf(issue: LinearIssue, fields: SourceFields | undefined) {
	const from = fields?.app?.from ?? "project";
	if (from === "team") return issue.team?.name;
	if (from === "project") return issue.project?.name;
	const prefix = fields?.app?.prefix?.trim().toLowerCase();
	if (!prefix) return undefined;
	const label = issue.labels.nodes.find((l) =>
		l.name.toLowerCase().startsWith(prefix),
	);
	return label ? prefixLabelApp(label.name, prefix) : undefined;
}

function inGroup(issue: LinearIssue, groupId: string | undefined) {
	if (!groupId) return undefined;
	return issue.labels.nodes.find((l) => l.parent?.id === groupId)?.name;
}

/** The first reason that applies, in the design's order: label, then fields. */
export function unsureReason(
	issue: LinearIssue,
	unsure: SourceUnsure | undefined,
): UnsureReason | undefined {
	if (!unsure) return undefined;
	const labels = new Set(unsure.labels ?? []);
	const label = issue.labels.nodes.find((l) => labels.has(l.id));
	if (label) return { type: "label", label: label.name };
	const missing = new Set(unsure.missing ?? []);
	for (const field of UNSURE_MISSING) {
		if (!missing.has(field)) continue;
		const empty =
			field === "priority"
				? !issue.priority
				: field === "project"
					? !issue.project
					: field === "assignee"
						? !issue.assignee
						: issue.estimate === null || issue.estimate === undefined;
		if (empty) return { type: "missing", field };
	}
	return undefined;
}

export function pulledRow(
	issue: LinearIssue,
	source: {
		section: "new" | "triaged" | string;
		unsure?: SourceUnsure;
		fields?: SourceFields;
	},
): PulledRow {
	const reason =
		source.section === "triaged"
			? unsureReason(issue, source.unsure)
			: undefined;
	const risk = inGroup(issue, source.fields?.risk?.labelGroup);
	const app = appOf(issue, source.fields)?.slice(0, LIMITS.app);
	const issueFields: PulledIssueFields = {};
	const priority = PRIORITIES[issue.priority];
	if (priority) issueFields.priority = priority;
	const type = inGroup(issue, source.fields?.type?.labelGroup);
	if (type) issueFields.type = type.slice(0, LIMITS.name);
	if (issue.state?.name)
		issueFields.state = issue.state.name.slice(0, LIMITS.name);
	return {
		externalId: issue.id,
		key: issue.identifier.slice(0, LIMITS.refExternalId),
		url: issue.url.slice(0, LIMITS.url),
		title: issue.title.trim().slice(0, LIMITS.title) || issue.identifier,
		app: app || undefined,
		tier: risk ? riskTier(risk) : undefined,
		uncertainty: reason
			? unsureCode(reason).slice(0, LIMITS.uncertainty)
			: undefined,
		issue: issueFields,
		sourceCreatedAt: Date.parse(issue.createdAt),
	};
}
