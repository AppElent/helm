import { describe, expect, it, vi } from "vitest";

vi.mock("expo-constants", () => ({
	default: { expoConfig: { scheme: "helm-preview" } },
}));

const { APP_SCHEME, schemeOf } = await import("./app-scheme");

describe("app scheme", () => {
	it("is the scheme of the running install's config", () => {
		expect(APP_SCHEME).toBe("helm-preview");
	});

	it("takes the first of several schemes", () => {
		expect(schemeOf(["helm-dev", "other"])).toBe("helm-dev");
	});

	it("refuses a config without a scheme", () => {
		expect(() => schemeOf(undefined)).toThrow("sets no scheme");
		expect(() => schemeOf([])).toThrow("sets no scheme");
	});
});
