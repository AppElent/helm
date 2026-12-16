import { describe, expect, it } from "vitest";
import { openedThreads, withOpenedThread } from "./thread-start.ts";

describe("opened threads", () => {
	it("remembers each opened thread once, newest last", () => {
		const once = withOpenedThread(null, "a");
		expect(openedThreads(once)).toEqual(["a"]);
		const twice = withOpenedThread(withOpenedThread(once, "b"), "a");
		expect(openedThreads(twice)).toEqual(["b", "a"]);
	});

	it("reads nothing from a missing or broken value", () => {
		expect(openedThreads(null)).toEqual([]);
		expect(openedThreads("{")).toEqual([]);
		expect(openedThreads('{"a":1}')).toEqual([]);
		expect(openedThreads('["a",1]')).toEqual(["a"]);
	});

	it("keeps only the newest hundred", () => {
		let stored: string | null = null;
		for (let i = 0; i < 120; i++) stored = withOpenedThread(stored, `t${i}`);
		const ids = openedThreads(stored);
		expect(ids).toHaveLength(100);
		expect(ids[0]).toBe("t20");
		expect(ids.at(-1)).toBe("t119");
	});
});
