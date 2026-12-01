import { describe, expect, it, vi } from "vitest";
import {
	runSocialSignIn,
	type SocialSignInDeps,
	SSO_REDIRECT_URL,
} from "./social-sign-in";

function deps(overrides: Partial<SocialSignInDeps> = {}): SocialSignInDeps {
	return {
		startApple: vi.fn(async () => {
			throw new Error("Apple not expected");
		}),
		startSSO: vi.fn(async () => {
			throw new Error("SSO not expected");
		}),
		before: { signIn: "sia_old", signUp: "sua_old" },
		...overrides,
	};
}

describe("Apple", () => {
	it("activates the session the sheet created", async () => {
		const setActive = vi.fn(async () => {});
		const d = deps({
			startApple: async () => ({ createdSessionId: "sess_1", setActive }),
		});
		expect(await runSocialSignIn("apple", d)).toBe("signedIn");
		expect(setActive).toHaveBeenCalledWith({ session: "sess_1" });
		expect(d.startSSO).not.toHaveBeenCalled();
	});

	it("treats a cancelled sheet as nothing", async () => {
		// Clerk swallows ERR_REQUEST_CANCELED and returns a null session.
		const d = deps({
			startApple: async () => ({
				createdSessionId: null,
				signUp: { status: null },
			}),
		});
		expect(await runSocialSignIn("apple", d)).toBe("canceled");
	});

	it("treats a thrown cancel as nothing", async () => {
		const d = deps({
			startApple: async () => {
				throw { code: "ERR_REQUEST_CANCELED" };
			},
		});
		expect(await runSocialSignIn("apple", d)).toBe("canceled");
	});

	it("calls a new verified sign-up missing a field incomplete", async () => {
		const d = deps({
			startApple: async () => ({
				createdSessionId: null,
				signUp: {
					id: "sua_new",
					status: "missing_requirements",
					verifications: { externalAccount: { status: "verified" } },
				},
			}),
		});
		expect(await runSocialSignIn("apple", d)).toBe("incomplete");
	});

	it("calls a new sign-in stopped at a second factor incomplete", async () => {
		const d = deps({
			startApple: async () => ({
				createdSessionId: null,
				signIn: {
					id: "sia_new",
					status: "needs_second_factor",
					firstFactorVerification: { strategy: "oauth_token_apple" },
				},
				signUp: { status: null },
			}),
		});
		expect(await runSocialSignIn("apple", d)).toBe("incomplete");
	});

	it("treats a cancel that hands back an earlier unfinished attempt as nothing", async () => {
		const d = deps({
			startApple: async () => ({
				createdSessionId: null,
				signIn: {
					id: "sia_old",
					status: "needs_second_factor",
					firstFactorVerification: { strategy: "oauth_token_apple" },
				},
				signUp: {
					id: "sua_old",
					status: "missing_requirements",
					verifications: { externalAccount: { status: "verified" } },
				},
			}),
		});
		expect(await runSocialSignIn("apple", d)).toBe("canceled");
	});

	it("fails when Clerk has not loaded", async () => {
		const d = deps({ startApple: async () => ({ createdSessionId: null }) });
		expect(await runSocialSignIn("apple", d)).toBe("failed");
	});

	it("fails on a real error", async () => {
		const d = deps({
			startApple: async () => {
				throw { errors: [{ code: "network_error" }] };
			},
		});
		expect(await runSocialSignIn("apple", d)).toBe("failed");
	});
});

describe("Microsoft", () => {
	it("opens the browser flow back to helm://sso-callback", async () => {
		const d = deps({
			startSSO: vi.fn(async () => ({
				createdSessionId: "sess_2",
				authSessionResult: { type: "success" },
			})),
		});
		expect(await runSocialSignIn("microsoft", d)).toBe("signedIn");
		expect(d.startSSO).toHaveBeenCalledWith({
			strategy: "oauth_microsoft",
			redirectUrl: SSO_REDIRECT_URL,
		});
		expect(SSO_REDIRECT_URL).toBe("helm://sso-callback");
		expect(d.startApple).not.toHaveBeenCalled();
	});

	it.each(["cancel", "dismiss"])(
		"treats a closed browser (%s) as nothing",
		async (type) => {
			const d = deps({
				startSSO: async () => ({
					createdSessionId: null,
					authSessionResult: { type },
				}),
			});
			expect(await runSocialSignIn("microsoft", d)).toBe("canceled");
		},
	);

	it("counts an existing session as signed in", async () => {
		const d = deps({
			startSSO: async () => ({
				createdSessionId: null,
				authSessionResult: { type: "success" },
				signIn: { existingSession: { sessionId: "sess_3" } },
			}),
		});
		expect(await runSocialSignIn("microsoft", d)).toBe("signedIn");
	});

	it("calls a success without a session incomplete", async () => {
		const d = deps({
			startSSO: async () => ({
				createdSessionId: null,
				authSessionResult: { type: "success" },
				signIn: { existingSession: undefined },
			}),
		});
		expect(await runSocialSignIn("microsoft", d)).toBe("incomplete");
	});

	it("fails when the flow never started", async () => {
		const d = deps({
			startSSO: async () => ({
				createdSessionId: null,
				authSessionResult: null,
			}),
		});
		expect(await runSocialSignIn("microsoft", d)).toBe("failed");
	});

	it("fails on a Clerk error", async () => {
		const d = deps({
			startSSO: async () => {
				throw { errors: [{ code: "network_error" }] };
			},
		});
		expect(await runSocialSignIn("microsoft", d)).toBe("failed");
	});
});
