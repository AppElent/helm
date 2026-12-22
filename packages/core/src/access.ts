import type { Locale } from "./i18n.ts";

/**
 * Who may use Helm, and what a client shows while it finds out.
 *
 * Sign-up is invite-only: the shared AppElent Clerk instance lets anyone with
 * an AppElent account sign in, so Helm keeps its own allowlist of Clerk user
 * ids in the Convex env var `HELM_ALLOWED_USER_IDS` (comma- or
 * whitespace-separated). Every Convex function checks it server-side.
 */
export function parseAllowlist(raw: string | undefined): ReadonlySet<string> {
	if (!raw) return new Set();
	return new Set(
		raw
			.split(/[\s,]+/)
			.map((id) => id.trim())
			.filter((id) => id.length > 0),
	);
}

export function isAllowed(raw: string | undefined, userId: string): boolean {
	return parseAllowlist(raw).has(userId);
}

/**
 * What `profiles.viewer` answers for a signed-in caller. `userId` is the Clerk
 * user id the server verified, so a client can tell an answer for the account
 * it shows now from one about the account it just switched away from.
 */
export type Viewer =
	| { status: "notAllowed"; userId: string }
	| {
			status: "allowed";
			userId: string;
			profile: { locale: Locale } | null;
			/** Deleted its Helm data and has not started again (APP-1953). */
			deleted?: boolean;
			deletedAt?: number;
	  };

export type AccessState =
	| "loading"
	| "signedOut"
	| "connecting"
	| "failed"
	| "notAllowed"
	| "ready";

/** How long a client waits for Clerk or Convex before it offers recovery. */
export const CONNECT_TIMEOUT_MS = 15_000;

/**
 * The one decision both clients make before showing a signed-in screen.
 * Navigation follows Clerk; protected data follows Convex (docs/standards/auth.md):
 * a signed-in user whose Convex session is not ready yet is `connecting`, never
 * bounced back to sign-in. A wait longer than `CONNECT_TIMEOUT_MS`, or a Clerk
 * that failed to load, is `failed`, so the screen can offer recovery.
 */
export function accessState(input: {
	clerkLoaded: boolean;
	clerkFailed?: boolean;
	signedIn: boolean | undefined;
	clerkUserId: string | null | undefined;
	convexAuthenticated: boolean;
	viewer: Viewer | undefined;
	timedOut: boolean;
}): AccessState {
	if (!input.clerkLoaded) {
		return input.clerkFailed || input.timedOut ? "failed" : "loading";
	}
	if (!input.signedIn) return "signedOut";
	const waiting =
		!input.convexAuthenticated ||
		input.viewer === undefined ||
		// Right after an account switch Convex can still answer for the old
		// account; never show that account's screen to the new one.
		input.viewer.userId !== input.clerkUserId;
	if (waiting) return input.timedOut ? "failed" : "connecting";
	if (input.viewer?.status === "notAllowed") return "notAllowed";
	return "ready";
}
