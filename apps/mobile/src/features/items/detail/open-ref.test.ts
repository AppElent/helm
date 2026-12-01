import { describe, expect, it, vi } from "vitest";
import { openRef } from "./open-ref";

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

	it("opens web links in the browser", () => {
		const o = openers();
		openRef(
			{ kind: "issue", provider: "linear", url: "https://linear.app/x" },
			o,
		);
		expect(o.openWeb).toHaveBeenCalledWith("https://linear.app/x");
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
