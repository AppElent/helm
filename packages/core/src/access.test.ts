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
		clerkUserId: "user_a",
		convexAuthenticated: true,
		viewer: { status: "allowed" as const, userId: "user_a", profile: null },
		timedOut: false,
	};

	it("waits for Clerk", () => {
		expect(accessState({ ...base, clerkLoaded: false })).toBe("loading");
	});

	it("offers recovery when Clerk fails to load or never does", () => {
		expect(
			accessState({ ...base, clerkLoaded: false, clerkFailed: true }),
		).toBe("failed");
		expect(accessState({ ...base, clerkLoaded: false, timedOut: true })).toBe(
			"failed",
		);
	});

	it("sends a signed-out reader to sign-in", () => {
		expect(accessState({ ...base, signedIn: false })).toBe("signedOut");
		expect(accessState({ ...base, signedIn: false, timedOut: true })).toBe(
			"signedOut",
		);
	});

	it("keeps a signed-in reader whose Convex session lags on a connecting screen", () => {
		expect(accessState({ ...base, convexAuthenticated: false })).toBe(
			"connecting",
		);
	});

	it("offers recovery when Convex never accepts the session", () => {
		expect(
			accessState({ ...base, convexAuthenticated: false, timedOut: true }),
		).toBe("failed");
	});

	it("waits for the viewer query", () => {
		expect(accessState({ ...base, viewer: undefined })).toBe("connecting");
	});

	it("never shows one account the answer meant for the previous one", () => {
		expect(accessState({ ...base, clerkUserId: "user_b" })).toBe("connecting");
		expect(
			accessState({
				...base,
				clerkUserId: "user_b",
				viewer: { status: "notAllowed", userId: "user_a" },
			}),
		).toBe("connecting");
	});

	it("stops an account that is not invited", () => {
		expect(
			accessState({
				...base,
				viewer: { status: "notAllowed", userId: "user_a" },
			}),
		).toBe("notAllowed");
	});

	it("lets an invited reader in", () => {
		expect(accessState(base)).toBe("ready");
	});
});
