import { describe, expect, it, vi } from "vitest";
import { openLink, openRef } from "./open-link";

const THREAD = "t3-thread://v2/env/thread:project:a:b";

function openers(openApp = vi.fn().mockResolvedValue(true)) {
	return { openApp, openWeb: vi.fn().mockResolvedValue({}) };
}

describe("openRef", () => {
	it("opens a T3 thread ref in the T3 app, not the browser", () => {
		const o = openers();
		openRef({ kind: "thread", provider: "T3", url: THREAD }, o);
		expect(o.openApp).toHaveBeenCalledWith(THREAD);
		expect(o.openWeb).not.toHaveBeenCalled();
	});

	it("does nothing harmful when no app opens the link", async () => {
		const o = openers(vi.fn().mockRejectedValue(new Error("no handler")));
		expect(() =>
			openRef({ kind: "thread", provider: "t3", url: THREAD }, o),
		).not.toThrow();
		await Promise.resolve();
		expect(o.openWeb).not.toHaveBeenCalled();
	});

	it("hands a Linear or GitHub ref to its app, not the in-app browser", () => {
		const o = openers();
		openRef(
			{ kind: "issue", provider: "linear", url: "https://linear.app/x" },
			o,
		);
		openRef(
			{ kind: "pr", provider: "github", url: "https://github.com/o/r/pull/1" },
			o,
		);
		expect(o.openApp.mock.calls).toEqual([
			["https://linear.app/x"],
			["https://github.com/o/r/pull/1"],
		]);
		expect(o.openWeb).not.toHaveBeenCalled();
	});

	it("opens other web refs in the in-app browser", () => {
		const o = openers();
		openRef({ kind: "doc", provider: "notion", url: "https://notion.so/x" }, o);
		expect(o.openWeb).toHaveBeenCalledWith("https://notion.so/x");
		expect(o.openApp).not.toHaveBeenCalled();
	});

	it.each([
		{ kind: "issue", provider: "t3", url: THREAD },
		{ kind: "thread", provider: "t3", url: "javascript:alert(1)" },
		{ kind: "thread", provider: "t3", url: "" },
		{ kind: "thread", provider: "t3", url: undefined },
	])("opens nothing for %o", (ref) => {
		const o = openers();
		openRef(ref, o);
		expect(o.openApp).not.toHaveBeenCalled();
		expect(o.openWeb).not.toHaveBeenCalled();
	});
});

describe("openLink", () => {
	it("hands Linear and GitHub links to iOS", () => {
		const o = openers();
		openLink("https://linear.app/appelent/issue/APP-1", o);
		openLink("https://github.com/AppElent/helm/pull/92", o);
		expect(o.openApp).toHaveBeenCalledTimes(2);
		expect(o.openWeb).not.toHaveBeenCalled();
	});

	it("falls back to the in-app browser when iOS refuses the link", async () => {
		const o = openers(vi.fn().mockRejectedValue(new Error("no handler")));
		openLink("https://linear.app/x", o);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(o.openWeb).toHaveBeenCalledWith("https://linear.app/x");
	});

	it("opens other web links in the in-app browser", () => {
		const o = openers();
		openLink("https://helm.appelent.nl/i/abc", o);
		openLink("https://gist.github.com/x", o);
		expect(o.openWeb).toHaveBeenCalledTimes(2);
		expect(o.openApp).not.toHaveBeenCalled();
	});

	it.each([
		"javascript:alert(1)",
		"t3-thread://v2/env/thread:project:a:b",
		"",
		undefined,
	])("opens nothing for %s", (url) => {
		const o = openers();
		openLink(url, o);
		expect(o.openApp).not.toHaveBeenCalled();
		expect(o.openWeb).not.toHaveBeenCalled();
	});
});
