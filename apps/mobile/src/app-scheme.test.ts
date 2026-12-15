import { describe, expect, it, vi } from "vitest";

vi.mock("expo-application", () => ({
	applicationId: "com.appelent.helm.preview",
}));

const { APP_SCHEME, schemeOf } = await import("./app-scheme");

describe("app scheme", () => {
	it("uses the native install even when Metro serves another variant", () => {
		expect(APP_SCHEME).toBe("helm-preview");
		expect(schemeOf("com.appelent.helm.dev")).toBe("helm-dev");
		expect(schemeOf("com.appelent.helm")).toBe("helm");
	});

	it("refuses unknown or missing bundle IDs", () => {
		expect(() => schemeOf(null)).toThrow("Unrecognized");
		expect(() => schemeOf("com.appelent.helm.test")).toThrow("Unrecognized");
	});
});
