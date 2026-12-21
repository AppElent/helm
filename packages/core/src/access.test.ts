import { describe, expect, it } from "vitest";
import { accessState } from "./access.ts";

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
	});

	it("lets every signed-in reader in", () => {
		expect(accessState(base)).toBe("ready");
	});
});
