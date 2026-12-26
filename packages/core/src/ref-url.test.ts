import { describe, expect, it } from "vitest";
import { LIMITS } from "./model.ts";
import {
	isT3ThreadRef,
	nativeAppUrl,
	refLink,
	refUrl,
	storedUrl,
	t3ThreadRefUrl,
	t3ThreadUrl,
	webUrl,
} from "./ref-url.ts";

const THREAD =
	"t3-thread://v2/0c0eb609-de32-4bb4-9af2-7ae149502aa0/thread:project:8405914c-9119-4fc3-a463-3d92bafb06a3:a841d4e0-4f38-45b1-895c-eee9646d7057";
const T3_THREAD = { kind: "thread", provider: "t3" };

describe("refUrl", () => {
	it("keeps a T3 thread link on a T3 thread ref, as given", () => {
		expect(refUrl(T3_THREAD, THREAD)).toBe(THREAD);
		expect(refUrl({ kind: "thread", provider: "T3" }, THREAD)).toBe(THREAD);
	});

	it("refuses a T3 thread link on any other ref kind or provider", () => {
		expect(refUrl({ kind: "issue", provider: "t3" }, THREAD)).toBeUndefined();
		expect(refUrl({ kind: "pr", provider: "github" }, THREAD)).toBeUndefined();
		expect(
			refUrl({ kind: "thread", provider: "claude" }, THREAD),
		).toBeUndefined();
	});

	it("keeps http(s) on every ref", () => {
		expect(refUrl(T3_THREAD, "https://t3.example/x")).toBe(
			"https://t3.example/x",
		);
		expect(
			refUrl({ kind: "issue", provider: "linear" }, "http://linear.app/a"),
		).toBe("http://linear.app/a");
	});

	it.each([
		"javascript:alert(1)",
		"data:text/html,<script>alert(1)</script>",
		"file:///etc/passwd",
		"linear://issue/APP-1",
		"helm://item/a",
		"",
	])("refuses %s on a T3 thread ref", (url) => {
		expect(refUrl(T3_THREAD, url)).toBeUndefined();
	});

	it("leaves a missing URL missing", () => {
		expect(refUrl(T3_THREAD, undefined)).toBeUndefined();
	});
});

describe("t3ThreadUrl", () => {
	it.each([
		["wrong version", "t3-thread://v1/env/thread-1"],
		["no version", "t3-thread://env/thread-1"],
		["missing thread", "t3-thread://v2/env"],
		["empty thread", "t3-thread://v2/env/"],
		["extra segment", "t3-thread://v2/env/thread-1/more"],
		["credentials", "t3-thread://user:pw@v2/env/thread-1"],
		["query", "t3-thread://v2/env/thread-1?x=1"],
		["fragment", "t3-thread://v2/env/thread-1#x"],
		["upper-case scheme", "T3-THREAD://v2/env/thread-1"],
		["encoded", "t3-thread://v2/env/thread%2F1"],
		["whitespace", "t3-thread://v2/env/thread-1 "],
		["too long", `t3-thread://v2/env/${"a".repeat(2048)}`],
	])("refuses %s", (_, url) => {
		expect(t3ThreadUrl(url)).toBeUndefined();
	});

	it("accepts the shape T3 hands out", () => {
		expect(t3ThreadUrl(THREAD)).toBe(THREAD);
		expect(t3ThreadUrl("t3-thread://v2/local/abc_123")).toBe(
			"t3-thread://v2/local/abc_123",
		);
	});
});

describe("webUrl", () => {
	it("normalizes http(s) and refuses everything else", () => {
		expect(webUrl("https://helm.appelent.nl")).toBe(
			"https://helm.appelent.nl/",
		);
		expect(webUrl(THREAD)).toBeUndefined();
		expect(webUrl("javascript:alert(1)")).toBeUndefined();
		expect(webUrl("not a url")).toBeUndefined();
	});

	it("holds the length limit after normalizing (APP-2120)", () => {
		const base = "https://a.com/";
		const longest = `${base}${"a".repeat(LIMITS.url - base.length)}`;
		expect(storedUrl(longest)).toBe(longest);
		// 2,000 "€" fit as typed but grow to 18,000 percent-encoded characters.
		expect(storedUrl(`${base}${"€".repeat(2000)}`)).toBeUndefined();
	});
});

describe("nativeAppUrl", () => {
	it.each([
		"https://linear.app/appelent/issue/APP-1944/slug",
		"https://github.com/AppElent/helm/pull/92",
		"https://www.github.com/AppElent/helm",
	])("keeps %s", (url) => {
		expect(nativeAppUrl(url)).toBe(url);
	});

	it.each([
		"https://helm.appelent.nl/i/abc",
		"https://gist.github.com/x",
		"https://linear.app.evil.example/x",
		"https://evil.example/?u=https://linear.app",
		"http://linear.app/x",
		THREAD,
		"javascript:alert(1)",
		undefined,
	])("refuses %s", (url) => {
		expect(nativeAppUrl(url)).toBeUndefined();
	});
});

describe("isT3ThreadRef", () => {
	it("is only a thread ref from t3", () => {
		expect(isT3ThreadRef(T3_THREAD)).toBe(true);
		expect(isT3ThreadRef({ kind: "issue", provider: "t3" })).toBe(false);
	});
});

describe("t3ThreadRefUrl", () => {
	it("is the T3 thread link of a T3 thread ref only", () => {
		expect(t3ThreadRefUrl({ ...T3_THREAD, url: THREAD })).toBe(THREAD);
		expect(
			t3ThreadRefUrl({ kind: "issue", provider: "t3", url: THREAD }),
		).toBeUndefined();
		expect(
			t3ThreadRefUrl({ ...T3_THREAD, url: "https://t3.example" }),
		).toBeUndefined();
	});
});

describe("refLink (APP-1940)", () => {
	it("opens a T3 thread ref with its link in the app", () => {
		expect(refLink({ ...T3_THREAD, url: THREAD })).toEqual({
			url: THREAD,
			opens: "app",
		});
	});

	it("opens a web link in the browser", () => {
		expect(
			refLink({
				kind: "issue",
				provider: "linear",
				url: "https://linear.app/x",
			}),
		).toEqual({ url: "https://linear.app/x", opens: "web" });
	});

	it.each([
		{ ...T3_THREAD },
		{ ...T3_THREAD, url: "" },
		{ ...T3_THREAD, url: "javascript:alert(1)" },
		{ kind: "issue", provider: "t3", url: THREAD },
	])("has no link for %o", (ref) => {
		expect(refLink(ref)).toBeUndefined();
	});
});
