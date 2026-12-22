import { fmt } from "./i18n.ts";

/**
 * The issues an item belongs to (APP-1993): its `issue` refs, shown on the
 * row as "APP-1449 +3" and on the item page as the Issues block.
 */
type RefLike = {
	kind: string;
	externalId: string;
	provider?: string;
	url?: string;
};

/**
 * Where an issue lives, from its link: the path before /issue/ or /issues/
 * (linear.app/<team>/issue/…, github.com/<owner>/<repo>/issues/…), else the
 * first path segment.
 */
function workspace(url: string | undefined): string | undefined {
	const path = url?.match(/^[a-z]+:\/\/[^/]+\/([^?#]*)/i)?.[1];
	if (!path) return undefined;
	const scope = path.match(/^(.+?)\/issues?\//i)?.[1] ?? path.split("/")[0];
	return scope?.toLowerCase() || undefined;
}

/**
 * One issue's identity: provider, workspace and key. APP-7 in two Linear
 * workspaces is two issues; a ref without a link matches any workspace.
 */
export function issueRefKey(ref: RefLike): string {
	return [
		ref.provider ?? "",
		workspace(ref.url) ?? "",
		ref.externalId.toUpperCase(),
	].join(":");
}

function sameIssue(a: RefLike, b: RefLike): boolean {
	if ((a.provider ?? "") !== (b.provider ?? "")) return false;
	if (a.externalId.toUpperCase() !== b.externalId.toUpperCase()) return false;
	const left = workspace(a.url);
	const right = workspace(b.url);
	return left === undefined || right === undefined || left === right;
}

/**
 * The item's issue refs, in the order the agent gave them, each issue once.
 * Of two refs to the same issue, the one with a link wins.
 */
export function issueRefs<T extends RefLike>(refs: readonly T[]): T[] {
	const out: T[] = [];
	for (const ref of refs) {
		if (ref.kind !== "issue") continue;
		const index = out.findIndex((seen) => sameIssue(seen, ref));
		if (index < 0) out.push(ref);
		else if (!out[index]?.url && ref.url) out[index] = ref;
	}
	return out;
}

/** The keys of the item's issues, for search and the row. */
export function issueKeys(refs: readonly RefLike[]): string[] {
	return issueRefs(refs).map((ref) => ref.externalId);
}

/** What a row shows: the first key, and how many more there are. */
export function rowIssues(
	refs: readonly RefLike[],
): { first: string; more: number } | undefined {
	const keys = issueKeys(refs);
	const [first] = keys;
	return first ? { first, more: keys.length - 1 } : undefined;
}

export type IssueRefMessages = {
	more: string;
	one: string;
	several: string;
};

/** "+3" after the first key on a row. */
export function moreText(
	more: number,
	messages: Pick<IssueRefMessages, "more">,
): string {
	return fmt(messages.more, { count: more });
}

/** What a screen reader says for a row's issues, the count included. */
export function rowIssuesLabel(
	issues: { first: string; more: number },
	messages: IssueRefMessages,
): string {
	return issues.more > 0
		? fmt(messages.several, { id: issues.first, count: issues.more })
		: fmt(messages.one, { id: issues.first });
}

/** "APP-1449", or "APP-1449 +3" for several: a row's issues as one text. */
export function rowIssuesText(
	issues: { first: string; more: number },
	messages: Pick<IssueRefMessages, "more">,
): string {
	return issues.more > 0
		? `${issues.first} ${moreText(issues.more, messages)}`
		: issues.first;
}

/** The item's issues as a row shows them, or undefined without one. */
export function issuesText(
	refs: readonly RefLike[],
	messages: Pick<IssueRefMessages, "more">,
): string | undefined {
	const issues = rowIssues(refs);
	return issues ? rowIssuesText(issues, messages) : undefined;
}

/** The longest title a toast or banner names an item by. */
export const NAME_MAX = 40;

/** A title cut at a word, with an ellipsis, to at most `max` characters. */
export function clipTitle(title: string, max = NAME_MAX): string {
	const text = title.trim().replace(/\s+/g, " ");
	if (text.length <= max) return text;
	const cut = text.slice(0, max - 1);
	// Cut inside a word: drop that word, unless it is most of the title.
	const space = cut.lastIndexOf(" ");
	const atWordEnd = /[\s.,;:!?]/.test(text.charAt(max - 1));
	const word = atWordEnd || space <= max / 2 ? cut : cut.slice(0, space);
	return `${word.replace(/[\s.,;:!?–—-]+$/, "")}…`;
}

/**
 * How a toast, banner or answer names an item (APP-2003): its issues as the
 * row shows them, else its title cut short. Never the item's own id, which
 * looks like an issue key.
 */
export function itemName(
	item: { title: string; refs: readonly RefLike[] },
	messages: Pick<IssueRefMessages, "more">,
): string {
	return issuesText(item.refs, messages) ?? clipTitle(item.title);
}

/**
 * An answer's line under its title in History: "Merge · 14:02 · APP-1 +2",
 * or only choice and time when the item has no issue (the title names it).
 */
export function answerMeta(
	answer: { choice: string; time: string; refs: readonly RefLike[] },
	templates: { withIssues: string; withoutIssues: string },
	messages: Pick<IssueRefMessages, "more">,
): string {
	const id = issuesText(answer.refs, messages);
	return id
		? fmt(templates.withIssues, {
				choice: answer.choice,
				time: answer.time,
				id,
			})
		: fmt(templates.withoutIssues, {
				choice: answer.choice,
				time: answer.time,
			});
}
