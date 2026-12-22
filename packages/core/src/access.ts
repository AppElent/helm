import type { Locale } from "./i18n.ts";

/**
 * What a client shows while it finds out who is signed in. Every signed-in
 * AppElent account has its own Helm (APP-1946): there is no invite list, and
 * every Convex function scopes its rows to the caller.
 */

/**
 * What `profiles.viewer` answers for a signed-in caller. `userId` is the Clerk
 * user id the server verified, so a client can tell an answer for the account
 * it shows now from one about the account it just switched away from.
 */
export type Viewer = {
	/** Always "allowed"; kept so app builds from before APP-1946 still read it. */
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
	return "ready";
}
