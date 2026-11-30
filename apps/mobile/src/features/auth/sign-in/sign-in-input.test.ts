import { describe, expect, it } from "vitest";
import { CODE_LENGTH, isPlausibleEmail, normalizeCode } from "./sign-in-input";

describe("isPlausibleEmail", () => {
	it("accepts an address with surrounding spaces", () => {
		expect(isPlausibleEmail("  eric+clerk_test@example.com ")).toBe(true);
	});

	it.each(["", "eric", "eric@", "eric@example", "e ric@example.com"])(
		"rejects %j",
		(value) => {
			expect(isPlausibleEmail(value)).toBe(false);
		},
	);
});

describe("normalizeCode", () => {
	it("keeps digits only, up to the code length", () => {
		expect(normalizeCode("42 42-42 99")).toBe("424242");
		expect(normalizeCode("abc")).toBe("");
		expect(normalizeCode("1234567890")).toHaveLength(CODE_LENGTH);
	});
});
