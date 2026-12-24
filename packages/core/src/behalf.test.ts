import { describe, expect, it } from "vitest";
import { canReverse, isBehalf, msLeft, reversibleUntil } from "./behalf.ts";
import { REVERSE_WINDOW_MS } from "./model.ts";

describe("behalf", () => {
	const at = 1_000;
	it("marks only delegate and default answers", () => {
		expect(isBehalf("delegate")).toBe(true);
		expect(isBehalf("default")).toBe(true);
		expect(isBehalf("app")).toBe(false);
		expect(isBehalf(undefined)).toBe(false);
	});
	it("allows reversing up to and including 24 hours", () => {
		const until = reversibleUntil({ at });
		expect(until).toBe(at + REVERSE_WINDOW_MS);
		expect(canReverse({ at, via: "delegate" }, until)).toBe(true);
		expect(canReverse({ at, via: "delegate" }, until + 1)).toBe(false);
		expect(canReverse({ at, via: "default", reversed: true }, at)).toBe(false);
		expect(canReverse({ at, via: "app" }, at)).toBe(false);
	});
	it("never counts below zero", () => {
		expect(msLeft(10, 20)).toBe(0);
		expect(msLeft(20, 10)).toBe(10);
	});
});
