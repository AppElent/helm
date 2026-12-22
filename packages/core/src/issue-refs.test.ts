import { describe, expect, it } from "vitest";
import {
	answerMeta,
	clipTitle,
	issueKeys,
	issueRefKey,
	issueRefs,
	issuesText,
	itemName,
	moreText,
	NAME_MAX,
	rowIssues,
	rowIssuesLabel,
	rowIssuesText,
} from "./issue-refs.ts";
import { MESSAGES, PHONE_MESSAGES } from "./messages.ts";

const issue = (externalId: string) => ({ kind: "issue", externalId });

describe("issue refs (APP-1993)", () => {
	it("keeps only issue refs, in order, each key once", () => {
		const refs = [
			issue("APP-2"),
			{ kind: "pr", externalId: "12" },
			issue("APP-1"),
			issue("app-2"),
		];
		expect(issueRefs(refs).map((ref) => ref.externalId)).toEqual([
			"APP-2",
			"APP-1",
		]);
		expect(issueKeys(refs)).toEqual(["APP-2", "APP-1"]);
	});

	it("keeps the same key in two workspaces apart, and prefers a ref with a link", () => {
		const ws = (team: string, url = true) => ({
			kind: "issue",
			externalId: "APP-7",
			provider: "linear",
			url: url ? `https://linear.app/${team}/issue/APP-7/x` : "",
		});
		expect(issueRefs([ws("one"), ws("two")])).toHaveLength(2);
		expect(rowIssues([ws("one"), ws("two")])).toEqual({
			first: "APP-7",
			more: 1,
		});
		expect(issueRefKey(ws("one"))).not.toBe(issueRefKey(ws("two")));
		const kept = issueRefs([ws("one", false), ws("one")]);
		expect(kept).toHaveLength(1);
		expect(kept[0]?.url).toContain("linear.app/one");
		expect(
			issueRefs([ws("one"), { ...ws("one"), provider: "github" }]),
		).toHaveLength(2);
	});

	it("keeps the same number in two GitHub repositories apart", () => {
		const gh = (repo: string) => ({
			kind: "issue",
			externalId: "7",
			provider: "github",
			url: `https://github.com/acme/${repo}/issues/7`,
		});
		expect(issueRefs([gh("api"), gh("web")])).toHaveLength(2);
		expect(issueRefs([gh("api"), gh("api")])).toHaveLength(1);
	});

	it("gives a row the first key and the count of the rest", () => {
		expect(rowIssues([])).toBeUndefined();
		expect(
			rowIssues([{ kind: "error", externalId: "HELM-1" }]),
		).toBeUndefined();
		expect(rowIssues([issue("APP-1")])).toEqual({ first: "APP-1", more: 0 });
		const twelve = Array.from({ length: 12 }, (_, i) => issue(`APP-${i + 1}`));
		expect(rowIssues(twelve)).toEqual({ first: "APP-1", more: 11 });
	});

	it("names the count for screen readers in both languages", () => {
		const { en, nl } = MESSAGES;
		expect(moreText(3, en.issueRefs)).toBe("+3");
		expect(rowIssuesLabel({ first: "APP-1", more: 0 }, en.issueRefs)).toBe(
			"Issue APP-1",
		);
		expect(rowIssuesLabel({ first: "APP-1", more: 3 }, en.issueRefs)).toBe(
			"Issues APP-1 and 3 more",
		);
		expect(rowIssuesLabel({ first: "APP-1", more: 3 }, nl.issueRefs)).toBe(
			"Issues APP-1 en nog 3",
		);
	});
});

describe("naming an item on toasts, banners and History (APP-2003)", () => {
	const { en, nl } = MESSAGES;
	const none = { title: "Pick a name for the new app", refs: [] };
	const one = { title: "x", refs: [issue("APP-1")] };
	const several = {
		title: "x",
		refs: [issue("APP-1"), issue("APP-2"), issue("APP-3")],
	};

	it("names an item by its issues as a row does, else by its title", () => {
		expect(issuesText(none.refs, en.issueRefs)).toBeUndefined();
		expect(issuesText(one.refs, en.issueRefs)).toBe("APP-1");
		expect(issuesText(several.refs, nl.issueRefs)).toBe("APP-1 +2");
		expect(rowIssuesText({ first: "APP-1", more: 2 }, en.issueRefs)).toBe(
			"APP-1 +2",
		);
		expect(itemName(none, en.issueRefs)).toBe("Pick a name for the new app");
		expect(itemName(one, en.issueRefs)).toBe("APP-1");
		expect(itemName(several, en.issueRefs)).toBe("APP-1 +2");
		// Never the item's own id, whatever refs of other kinds it has.
		expect(
			itemName(
				{ title: "Fix it", refs: [{ kind: "error", externalId: "HELM-9" }] },
				en.issueRefs,
			),
		).toBe("Fix it");
	});

	it("cuts a long title at a word, with an ellipsis", () => {
		expect(clipTitle("  Short   title ")).toBe("Short title");
		const long =
			"Share the shopping list with housemates, including email invites";
		const clipped = clipTitle(long);
		expect(clipped).toBe("Share the shopping list with housemates…");
		expect(clipped.length).toBeLessThanOrEqual(NAME_MAX);
		expect(clipTitle("a".repeat(60))).toBe(`${"a".repeat(NAME_MAX - 1)}…`);
		expect(itemName({ title: long, refs: [] }, en.issueRefs)).toBe(clipped);
	});

	it("leaves the issues off History's line when there are none", () => {
		const line = (refs: { kind: string; externalId: string }[]) =>
			answerMeta(
				{ choice: "Merge", time: "14:02", refs },
				{
					withIssues: en.answered.rowMeta,
					withoutIssues: en.answered.rowMetaNoIssue,
				},
				en.issueRefs,
			);
		expect(line(none.refs)).toBe("Merge · 14:02");
		expect(line(one.refs)).toBe("Merge · 14:02 · APP-1");
		expect(line(several.refs)).toBe("Merge · 14:02 · APP-1 +2");
		expect(
			answerMeta(
				{ choice: "Mergen", time: "14:02", refs: several.refs },
				{
					withIssues: PHONE_MESSAGES.nl.answered.row,
					withoutIssues: PHONE_MESSAGES.nl.answered.rowNoIssue,
				},
				nl.issueRefs,
			),
		).toBe("Mergen · 14:02 · APP-1 +2");
	});
});
