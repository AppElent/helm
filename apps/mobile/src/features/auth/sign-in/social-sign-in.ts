/**
 * Sign in with Apple or Microsoft, all the way to an active session. Ported
 * from Gather's `useSocialSignIn` (APP-1084), kept free of React and React
 * Native so the outcomes are tested in Node.
 *
 * Apple goes through the iOS system sheet (`@clerk/expo/apple`); Microsoft
 * opens an in-app browser through Core 3's `useSSO()`, which returns to
 * `<scheme>://sso-callback` and activates the session itself. The scheme is
 * the install variant's (`helm`, `helm-preview`, `helm-dev`; app.config.ts).
 * Each variant's callback and bundle id are on its Clerk instance's
 * allowlist.
 *
 * Backing out of the sheet or the browser is not an error. Nothing here
 * navigates: once the session is active, `isSignedIn` flips and the sign-in
 * route redirects into the app, the same as after an email code.
 */

export const SOCIAL_PROVIDERS = ["apple", "microsoft"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

/** Where the Microsoft browser returns; allowlisted on the Clerk instance. */
export function ssoRedirectUrl(scheme: string): string {
	return `${scheme}://sso-callback`;
}

/** What one attempt ended in. Only `incomplete` and `failed` show a message. */
export type SocialOutcome = "signedIn" | "canceled" | "incomplete" | "failed";

/** The code Clerk and expo-apple-authentication use for "the person backed out". */
const CANCELED = "ERR_REQUEST_CANCELED";

type Attempt = { id?: string | null; status?: string | null } | null;

type AppleResult = {
	createdSessionId: string | null;
	setActive?: (params: { session: string }) => Promise<unknown>;
	signIn?:
		| (Attempt & {
				firstFactorVerification?: { strategy?: string | null } | null;
		  })
		| null;
	signUp?:
		| (Attempt & {
				verifications?: {
					externalAccount?: { status?: string | null } | null;
				} | null;
		  })
		| null;
};

type SSOResult = {
	createdSessionId: string | null;
	authSessionResult: { type: string } | null;
	signIn?: { existingSession?: unknown } | null;
};

export type SocialSignInDeps = {
	startApple: () => Promise<AppleResult>;
	startSSO: (params: {
		strategy: "oauth_microsoft";
		redirectUrl: string;
	}) => Promise<SSOResult>;
	/** The sign-in and sign-up attempts the client holds before the flow. */
	before: { signIn?: string | null; signUp?: string | null };
	/** This install's URL scheme, for the Microsoft callback. */
	scheme: string;
};

function isCanceled(cause: unknown): boolean {
	return (
		typeof cause === "object" &&
		cause !== null &&
		(cause as { code?: unknown }).code === CANCELED
	);
}

async function apple(deps: SocialSignInDeps): Promise<SocialOutcome> {
	const { createdSessionId, setActive, signIn, signUp } =
		await deps.startApple();
	if (createdSessionId && setActive) {
		await setActive({ session: createdSessionId });
		return "signedIn";
	}
	// Clerk had not loaded yet: say so rather than nothing.
	if (!signUp) return "failed";
	// Clerk returns a null session both on a cancel and on an attempt that
	// stopped short, with whatever the client last held. Only an attempt this
	// flow made counts: a verified Apple sign-up missing a field, or an Apple
	// sign-in at a step this app has no screen for.
	const newSignUp =
		signUp.id !== deps.before.signUp &&
		signUp.status === "missing_requirements" &&
		signUp.verifications?.externalAccount?.status === "verified";
	const newSignIn =
		signIn?.id !== deps.before.signIn &&
		signIn?.firstFactorVerification?.strategy === "oauth_token_apple" &&
		(signIn.status === "needs_second_factor" ||
			signIn.status === "needs_client_trust");
	return newSignUp || newSignIn ? "incomplete" : "canceled";
}

async function microsoft(deps: SocialSignInDeps): Promise<SocialOutcome> {
	const { createdSessionId, signIn, authSessionResult } = await deps.startSSO({
		strategy: "oauth_microsoft",
		redirectUrl: ssoRedirectUrl(deps.scheme),
	});
	// No result: the flow never started (Clerk had not loaded).
	if (!authSessionResult) return "failed";
	// A closed browser is `cancel` or `dismiss`: the person backed out.
	if (authSessionResult.type !== "success") return "canceled";
	return createdSessionId || signIn?.existingSession
		? "signedIn"
		: "incomplete";
}

/** Runs one provider's flow and says how it ended; never throws. */
export async function runSocialSignIn(
	provider: SocialProvider,
	deps: SocialSignInDeps,
): Promise<SocialOutcome> {
	try {
		return provider === "apple" ? await apple(deps) : await microsoft(deps);
	} catch (cause) {
		return isCanceled(cause) ? "canceled" : "failed";
	}
}
