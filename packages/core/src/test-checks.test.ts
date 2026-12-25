import { expect, it } from "vitest";
import { allOk, change, complete, overall, restore } from "./test-checks";

const checks = [
	{ id: "one", scenario: "Start", expected: "Ready" },
	{ id: "two", scenario: "Exit", expected: "Closed" },
];
it("keeps unchanged draft rows across navigation and reordered versions", () => {
	const draft = change(allOk(checks), 1, {
		result: "problem",
		comment: "Still open",
	});
	const saved = { checks, draft };
	expect(overall(complete(checks, draft) ?? [])).toBe(1);
	expect(restore(saved, checks)).toEqual(draft);
	const next = [checks[1], { ...checks[0], expected: "New" }];
	const restored = restore(saved, next);
	expect(restored[0]).toEqual(draft[1]);
	expect(complete(next, restored)).toBeUndefined();
	expect(complete(next, change(restored, 1, { result: "ok" }))).toEqual([
		draft[1],
		{ id: "one", result: "ok" },
	]);
});
