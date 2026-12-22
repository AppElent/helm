import { describe, expect, it } from "vitest";
import {
	issueKeys,
	issueRefKey,
	issueRefs,
	moreText,
	rowIssues,
	rowIssuesLabel,
} from "./issue-refs.ts";
import { MESSAGES } from "./messages.ts";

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
