import { fmt } from "./i18n.ts";

/**
 * The issues an item belongs to (APP-1993): its `issue` refs, shown on the
 * row as "APP-1449 +3" and on the item page as the Issues block.
 */
type RefLike = { kind: string; externalId: string };

/** The item's issue refs, in the order the agent gave them, each key once. */
export function issueRefs<T extends RefLike>(refs: readonly T[]): T[] {
	const seen = new Set<string>();
	return refs.filter((ref) => {
		if (ref.kind !== "issue") return false;
		const key = ref.externalId.toUpperCase();
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** The keys of the item's issue refs, each once. */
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
export function moreText(more: number, messages: IssueRefMessages): string {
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
