import { canReverse, msLeft, reversibleUntil } from "@helm/core/behalf";
import { fmt } from "@helm/core/i18n";
import { waitParts, waitTemplate } from "@helm/core/inbox";
import { rowIssues } from "@helm/core/issue-refs";
import type { Answer, Item } from "@helm/core/view";
import type { BehalfAnswer } from "../../lib/helm/api";
import type { Messages } from "../../lib/i18n";

/**
 * The pure parts of "Namens jou" (designs/delegation/delegation_final.md
 * N1–N7, D1–D3): which answers can still be reversed, and the words the
 * quiet row, the list and the item block use.
 */

/** The rows the quiet row counts: still reversible by this clock, newest first. */
export function reversibleRows(
	rows: readonly BehalfAnswer[],
	now: number,
): BehalfAnswer[] {
	return rows.filter((row) => canReverse(row.answer, now));
}

/** A duration in the app's wait units: "<1 min", "45 min", "3u", "2d". */
export function durationText(ms: number, row: Messages["row"]): string {
	const { value, unit } = waitParts(0, Math.max(0, ms));
	return fmt(waitTemplate(unit, row), { value });
}

/** "23u": how long the answer can still be reversed. */
export function reverseLeftText(
	answer: Pick<Answer, "at">,
	now: number,
	row: Messages["row"],
): string {
	return durationText(msLeft(reversibleUntil(answer), now), row);
}

/** Who answered on the user's behalf: the delegate, or Helm for a default. */
export function behalfAgent(
	answer: Pick<Answer, "via" | "delegate">,
	messages: Pick<Messages, "behalf">,
): string {
	return answer.delegate?.name ?? messages.behalf.helm;
}

/**
 * Who gets the user's new answer: the delegate for its own answer, else the
 * agent that asked ("de agent" when Helm cannot name it).
 */
export function receivingAgent(
	answer: Pick<Answer, "delegate">,
	item: Pick<Item, "origin">,
	messages: Pick<Messages, "behalf">,
): string {
	if (answer.delegate) return answer.delegate.name;
	return item.origin.type === "mcp"
		? item.origin.client
		: messages.behalf.theAgent;
}

/** "Keuzes APP-1388", or the title for an item without an issue (N1 subline). */
export function behalfWhat(
	item: Pick<Item, "section" | "title" | "refs">,
	messages: Pick<Messages, "sections">,
): string {
	const issues = rowIssues(item.refs);
	return issues
		? `${messages.sections[item.section]} ${issues.first}`
		: item.title;
}

/** How long the item waited before Helm answered with the recommendation. */
export function defaultWaitMs(
	answer: Pick<Answer, "at">,
	item: Pick<Item, "createdAt">,
): number {
	return Math.max(0, answer.at - item.createdAt);
}

/** The pieces of a message around one placeholder, to show its value in bold. */
export function splitAround(
	template: string,
	placeholder: string,
): [string, string] {
	const at = template.indexOf(placeholder);
	if (at < 0) return [template, ""];
	return [template.slice(0, at), template.slice(at + placeholder.length)];
}
