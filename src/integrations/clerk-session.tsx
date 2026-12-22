import { useAuth, useClerk, useReverification, useUser } from "@clerk/react";
import { RECENT_SIGN_IN_MINUTES } from "@helm/core/inbox";
import { useMutation } from "convex/react";
import { type ReactNode, useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { recentFromAge, type Session, SessionProvider } from "../lib/session";

const RECENT = {
	reverification: {
		level: "first_factor",
		afterMinutes: RECENT_SIGN_IN_MINUTES,
	},
} as const;

/**
 * Clerk's answer to "did you sign in within 5 minutes". A miss returns
 * Clerk's reverification hint, so `useReverification` opens its own sign-in
 * modal and asks again afterwards (the same check as account deletion).
 */
const REVERIFY_HINT = {
	clerk_error: {
		type: "forbidden",
		reason: "reverification-error",
		metadata: { reverification: RECENT.reverification },
	},
} as const;

/** The account as the signed-in screens see it, from Clerk and Convex. */
export function ClerkSession({ children }: { children: ReactNode }) {
	const { user } = useUser();
	const { signOut } = useAuth();
	const clerk = useClerk();
	const saveLocale = useMutation(api.profiles.setLocale);
	const reverify = useReverification(async () => {
		// The cached factor age can be minutes old: read it fresh, or a
		// sign-in that just expired would pass without a prompt.
		await clerk.session?.reload();
		return clerk.session?.checkAuthorization(RECENT) ? true : REVERIFY_HINT;
	});

	const value = useMemo<Session>(
		() => ({
			userId: user?.id,
			name: user?.fullName ?? undefined,
			email: user?.primaryEmailAddress?.emailAddress,
			signOut: () => void signOut({ redirectUrl: "/sign-in" }),
			saveLocale: async (locale) => {
				await saveLocale({ locale });
			},
			recentSignInAt: () =>
				recentFromAge(clerk.session?.factorVerificationAge?.[0], Date.now()),
			confirmIdentity: async () => {
				try {
					return (await reverify()) === true;
				} catch {
					// Cancelled or failed: nothing is sent.
					return false;
				}
			},
			// Skip the cache: the token must carry the `fva` of the sign-in
			// that just happened, not one minted before the reverification.
			sessionToken: async () =>
				(await clerk.session?.getToken({ skipCache: true })) ?? undefined,
		}),
		[user, signOut, saveLocale, clerk, reverify],
	);
	return <SessionProvider value={value}>{children}</SessionProvider>;
}
