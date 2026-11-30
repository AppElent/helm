import { describe, expect, it } from "vitest";
import {
	CODE_LENGTH,
	isPlausibleEmail,
	normalizeCode,
	pickSecondFactor,
} from "./sign-in-input";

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

describe("pickSecondFactor", () => {
	it("prefers an authenticator app, then a text, then an email code", () => {
		expect(
			pickSecondFactor([
				{ strategy: "email_code" },
				{ strategy: "phone_code" },
				{ strategy: "totp" },
			]),
		).toBe("totp");
		expect(
			pickSecondFactor([
				{ strategy: "email_code" },
				{ strategy: "phone_code" },
			]),
		).toBe("phone_code");
		expect(pickSecondFactor([{ strategy: "email_code" }])).toBe("email_code");
	});

	it("gives up when only a step the app cannot do is offered", () => {
		expect(pickSecondFactor([{ strategy: "backup_code" }])).toBeNull();
		expect(pickSecondFactor([])).toBeNull();
	});
});
