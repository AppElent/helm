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

/** What `profiles.viewer` answers for a signed-in caller. */
export type Viewer =
	| { status: "notAllowed" }
	| { status: "allowed"; profile: { locale: string } | null };

export type AccessState =
	| "loading"
	| "signedOut"
	| "connecting"
	| "notAllowed"
	| "ready";

/**
 * The one decision both clients make before showing a signed-in screen.
 * Navigation follows Clerk; protected data follows Convex (docs/standards/auth.md):
 * a signed-in user whose Convex session is not ready yet is `connecting`, never
 * bounced back to sign-in.
 */
export function accessState(input: {
	clerkLoaded: boolean;
	signedIn: boolean | undefined;
	convexAuthenticated: boolean;
	viewer: Viewer | undefined;
}): AccessState {
	if (!input.clerkLoaded) return "loading";
	if (!input.signedIn) return "signedOut";
	if (!input.convexAuthenticated) return "connecting";
	if (input.viewer === undefined) return "loading";
	if (input.viewer.status === "notAllowed") return "notAllowed";
	return "ready";
}
