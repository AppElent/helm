import { describe, expect, it } from "vitest";
import { accessState, isAllowed, parseAllowlist } from "./access.ts";

describe("parseAllowlist", () => {
	it("reads comma- and whitespace-separated ids", () => {
		expect([...parseAllowlist(" user_a,user_b\nuser_c  ")]).toEqual([
			"user_a",
			"user_b",
			"user_c",
		]);
	});

	it("admits nobody when unset or empty", () => {
		expect(parseAllowlist(undefined).size).toBe(0);
		expect(isAllowed("", "user_a")).toBe(false);
		expect(isAllowed(" , ", "")).toBe(false);
	});

	it("matches whole ids only", () => {
		expect(isAllowed("user_ab", "user_a")).toBe(false);
		expect(isAllowed("user_a,user_b", "user_b")).toBe(true);
	});
});

describe("accessState", () => {
	const base = {
		clerkLoaded: true,
		signedIn: true,
		convexAuthenticated: true,
		viewer: { status: "allowed" as const, profile: null },
	};

	it("waits for Clerk", () => {
		expect(accessState({ ...base, clerkLoaded: false })).toBe("loading");
	});

	it("sends a signed-out reader to sign-in", () => {
		expect(accessState({ ...base, signedIn: false })).toBe("signedOut");
	});

	it("keeps a signed-in reader whose Convex session lags on a connecting screen", () => {
		expect(accessState({ ...base, convexAuthenticated: false })).toBe(
			"connecting",
		);
	});

	it("waits for the viewer query", () => {
		expect(accessState({ ...base, viewer: undefined })).toBe("loading");
	});

	it("stops an account that is not invited", () => {
		expect(accessState({ ...base, viewer: { status: "notAllowed" } })).toBe(
			"notAllowed",
		);
	});

	it("lets an invited reader in", () => {
		expect(accessState(base)).toBe("ready");
	});
});
