import { canReverse, reversibleUntil } from "@helm/core/behalf";
import { fmt } from "@helm/core/i18n";
import { waitParts, waitTemplate } from "@helm/core/inbox";
import { issueRefs } from "@helm/core/issue-refs";
import type { Answer } from "@helm/core/items";
import type { BehalfEntry } from "../../data/helm-data";
import type { Messages } from "../../i18n";

/**
 * The words around answers on the user's behalf (APP-1623): who answered,
 * the mark, durations and the sentence VoiceOver reads. Pure, so the screens
 * stay thin and this is tested without rendering.
 */

/** A duration as the inbox writes waits: "<1 min", "12 min", "3u", "2d". */
export function span(ms: number, t: Pick<Messages, "inbox">): string {
	const parts = waitParts(0, Math.max(0, ms));
	return fmt(waitTemplate(parts.unit, t.inbox), { n: parts.value });
}

/** Who chose: the delegate, or Helm for a default answer. */
export function answererName(
	answer: Pick<Answer, "delegate">,
	t: Pick<Messages, "behalf">,
): string {
	return answer.delegate?.name ?? t.behalf.helm;
}

/**
 * Who gets the reversal: the delegate, else the agent that asked (for a
 * default answer), else "de agent".
 */
export function recipientName(
	answer: Pick<Answer, "delegate">,
	asker: string | undefined,
	t: Pick<Messages, "behalf">,
): string {
	return answer.delegate?.name ?? asker ?? t.behalf.theAgent;
}

/** How long the item waited before Helm answered with the recommendation. */
export function defaultWaitMs(answer: Pick<Answer, "at" | "item">): number {
	return Math.max(0, answer.at - (answer.item.createdAt ?? answer.at));
}

/** The mark: "namens jou · {agent}" or "advies na {wait}", never colour alone. */
export function markText(
	answer: Pick<Answer, "via" | "delegate" | "at" | "item">,
	t: Pick<Messages, "behalf" | "delegationMobile" | "inbox">,
): string {
	if (answer.via === "default")
		return fmt(t.behalf.markDefault, { wait: span(defaultWaitMs(answer), t) });
	return answer.delegate
		? fmt(t.delegationMobile.markAgent, { agent: answer.delegate.name })
		: t.delegationMobile.mark;
}

/** What the quiet row names: "{section} {issue}", else the item's title. */
export function whatLabel(
	answer: Pick<Answer, "item">,
	t: Pick<Messages, "sections">,
): string {
	const issue = issueRefs(answer.item.refs)[0];
	return issue
		? `${t.sections[answer.item.section]} ${issue.externalId}`
		: answer.item.title;
}

/**
 * The quiet row (N1): how many answers can still be reversed by this
 * device's clock, and the newest of them. Reversed ones never count.
 */
export function behalfSummary(
	entries: readonly BehalfEntry[],
	now: number,
): { count: number; latest: BehalfEntry | undefined } {
	const open = entries
		.filter((entry) => canReverse(entry.answer, now))
		.sort((a, b) => b.answer.at - a.answer.at);
	return { count: open.length, latest: open[0] };
}

/** N2: reversible first (newest first), then the reversed group. */
export function behalfGroups(
	entries: readonly BehalfEntry[],
	now: number,
): { open: BehalfEntry[]; reversed: BehalfEntry[] } {
	const newest = [...entries].sort((a, b) => b.answer.at - a.answer.at);
	return {
		open: newest.filter((entry) => canReverse(entry.answer, now)),
		reversed: newest.filter((entry) => entry.answer.reversed),
	};
}

/** Time left to reverse, or null when the window has passed. */
export function timeLeft(
	answer: Pick<Answer, "at" | "via" | "reversed">,
	now: number,
): number | null {
	return canReverse(answer, now) ? reversibleUntil(answer) - now : null;
}

/** The one sentence VoiceOver reads for the mark and the answer. */
export function a11yMark(
	answer: Pick<Answer, "at" | "via" | "reversed" | "delegate" | "choice">,
	now: number,
	when: (at: number) => string,
	t: Pick<Messages, "behalf">,
): string {
	const values = { agent: answererName(answer, t), answer: answer.choice };
	return canReverse(answer, now)
		? fmt(t.behalf.a11yMark, {
				...values,
				when: when(reversibleUntil(answer)),
			})
		: fmt(t.behalf.a11yMarkFinal, values);
}

/** "{date} {time}" as Beantwoord writes moments: "23 dec. 10:42". */
export function whenText(at: number, locale: string): string {
	return new Date(at).toLocaleString(locale, {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	});
}

/** A clock time only: "14:30". */
export function timeText(at: number, locale: string): string {
	return new Date(at).toLocaleTimeString(locale, {
		hour: "2-digit",
		minute: "2-digit",
	});
}

/**
 * The via of an answer as the screens treat it: an older server sent no
 * `via`, so a delegate means "delegate" there.
 */
export function behalfVia(
	answer: Pick<Answer, "via" | "delegate">,
): Answer["via"] {
	return answer.via ?? (answer.delegate ? "delegate" : undefined);
}

/**
 * Fills a "… · regel {rule}" line. A deleted rule drops that part and ends
 * with "regel verwijderd" instead.
 */
export function ruleLine(
	template: string,
	values: Record<string, string>,
	rule: string | undefined,
	ruleDeleted: string,
): string {
	if (rule) return fmt(template, { ...values, rule });
	const parts = template
		.split(" · ")
		.filter((part) => !part.includes("{rule}"));
	return [fmt(parts.join(" · "), values), ruleDeleted].join(" · ");
}

/**
 * Splits a sentence around `{answer}`, so the answer can be set in bold:
 * "{agent} koos {answer} namens jou" → ["Claude koos ", " namens jou"].
 */
export function aroundAnswer(
	template: string,
	values: Record<string, string>,
): [string, string] {
	const [before = "", after = ""] = template.split("{answer}");
	return [fmt(before, values), fmt(after, values)];
}
