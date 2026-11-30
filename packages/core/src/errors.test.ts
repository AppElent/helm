import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors.ts";
import { MESSAGES } from "./messages.ts";

describe("errorMessage", () => {
	it("shows the catalog text for a known server code", () => {
		expect(
			errorMessage(MESSAGES.nl, { data: { code: "notAllowed" } }, "x"),
		).toBe(MESSAGES.nl.serverErrors.notAllowed);
	});

	it("never shows raw server text", () => {
		expect(
			errorMessage(MESSAGES.en, new Error("Server Error: boom"), "fallback"),
		).toBe("fallback");
		expect(
			errorMessage(MESSAGES.en, { data: { code: "toString" } }, "fallback"),
		).toBe("fallback");
	});
});
