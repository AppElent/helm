import { unsureView } from "@helm/core/sources";
import {
	TRIAGE_PRIORITIES,
	TRIAGE_RISKS,
	TRIAGE_TYPES,
	type TriagePriority,
	type TriageRisk,
	type TriageType,
	unsureText,
} from "@helm/core/view";
import type { Messages } from "../../../i18n";

/**
 * How a triage row words its fields (W3, T1). A pulled issue's unsure reason
 * is a code ("missing:priority", "label:twijfel") worded per language; an
 * agent's free text shows as written. Priority and risk codes get their
 * catalog name; other values (a provider's own) pass through.
 */
export function unsureChip(
	t: Messages,
	uncertainty: string | undefined,
): string | undefined {
	if (!uncertainty) return undefined;
	const view = unsureView(uncertainty);
	return view ? unsureText(t.triage.reasons, view) : uncertainty;
}

export function priorityName(
	t: Messages,
	priority: string | undefined,
): string | undefined {
	return (TRIAGE_PRIORITIES as readonly string[]).includes(priority ?? "")
		? t.triage.priorities[priority as TriagePriority]
		: priority;
}

export function riskName(
	t: Messages,
	risk: string | undefined,
): string | undefined {
	return (TRIAGE_RISKS as readonly string[]).includes(risk ?? "")
		? t.triage.risks[risk as TriageRisk]
		: risk;
}

export function typeName(
	t: Messages,
	type: string | undefined,
): string | undefined {
	return (TRIAGE_TYPES as readonly string[]).includes(type ?? "")
		? t.triage.types[type as TriageType]
		: type;
}
