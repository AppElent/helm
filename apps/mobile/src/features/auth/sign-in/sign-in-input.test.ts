import { describe, expect, it } from "vitest";
import {
	CODE_LENGTH,
	clerkErrorCodes,
	isPlausibleEmail,
	isUnknownAccount,
	normalizeCode,
	pickSecondFactor,
	signUpErrorKey,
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

/** The shape of Clerk's `ClerkAPIResponseError`: codes under `errors`. */
function apiError(...codes: string[]) {
	return Object.assign(new Error("Clerk"), {
		code: "api_response_error",
		errors: codes.map((code) => ({ code })),
	});
}

describe("clerkErrorCodes", () => {
	it("reads each code and skips anything else", () => {
		const error = { errors: [{ code: "a" }, { code: 1 }, null, { code: "b" }] };
		expect(clerkErrorCodes(error)).toEqual(["a", "b"]);
	});

	it.each([null, undefined, "boom", new Error("plain"), { errors: "x" }])(
		"has no codes for %j",
		(error) => {
			expect(clerkErrorCodes(error)).toEqual([]);
		},
	);
});

describe("isUnknownAccount", () => {
	it("is true when Clerk finds no account for the email", () => {
		expect(isUnknownAccount(apiError("form_identifier_not_found"))).toBe(true);
	});

	it("is false for other failures", () => {
		expect(isUnknownAccount(apiError("too_many_requests"))).toBe(false);
		expect(isUnknownAccount(new Error("network"))).toBe(false);
	});
});

describe("signUpErrorKey", () => {
	it("names a breached password", () => {
		expect(signUpErrorKey(apiError("form_password_pwned"))).toBe(
			"passwordPwned",
		);
	});

	it.each([
		"form_password_length_too_short",
		"form_password_validation_failed",
	])("asks for a longer password on %s", (code) => {
		expect(signUpErrorKey(apiError(code))).toBe("passwordTooShort");
	});

	it("falls back to a general failure", () => {
		expect(signUpErrorKey(apiError("form_identifier_exists"))).toBe(
			"signUpFailed",
		);
		expect(signUpErrorKey(null)).toBe("signUpFailed");
	});
});
