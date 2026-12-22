import { RECENT_SIGN_IN_MINUTES } from "@helm/core/inbox";
import { createContext, type ReactNode, useContext } from "react";
import type { Locale } from "./i18n";

/**
 * What the signed-in screens need from the account: who is signed in, sign
 * out, the saved language, and the recent sign-in check before a merge or
 * release answer. `ClerkSession` (in the app gate) provides it from Clerk
 * and Convex; tests and the Playwright build provide a stub.
 */
export type Session = {
	/** The Clerk user id, for checks that bind to this account. */
	userId?: string;
	name?: string;
	email?: string;
	signOut(): void;
	saveLocale(locale: Locale): Promise<void>;
	/** When the user last signed in, if that was within the last 5 minutes. */
	recentSignInAt(): number | undefined;
	/** Asks the user to sign in again; resolves false when they cancel. */
	confirmIdentity(): Promise<boolean>;
	/**
	 * A fresh session token for the server's recent sign-in check (its `fva`
	 * claim), sent with merge and release answers. `undefined` when signed out.
	 */
	sessionToken(): Promise<string | undefined>;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({
	value,
	children,
}: {
	value: Session;
	children: ReactNode;
}) {
	return (
		<SessionContext.Provider value={value}>{children}</SessionContext.Provider>
	);
}

export function useSession(): Session {
	const session = useContext(SessionContext);
	if (!session)
		throw new Error("useSession must be used inside SessionProvider");
	return session;
}

/** Clerk's `factorVerificationAge` (minutes) as a timestamp, when recent. */
export function recentFromAge(
	ageMinutes: number | undefined,
	now: number,
): number | undefined {
	if (ageMinutes === undefined || ageMinutes < 0) return undefined;
	if (ageMinutes >= RECENT_SIGN_IN_MINUTES) return undefined;
	return now - ageMinutes * 60_000;
}

/** A session that is always freshly signed in, for tests and Playwright. */
export function stubSession(overrides: Partial<Session> = {}): Session {
	let confirmedAt: number | undefined;
	return {
		userId: "user_eric",
		name: "Eric Jansen",
		email: "eric@example.com",
		signOut: () => undefined,
		saveLocale: async () => undefined,
		recentSignInAt: () => confirmedAt,
		confirmIdentity: async () => {
			confirmedAt = Date.now();
			return true;
		},
		sessionToken: async () => "stub-session-token",
		...overrides,
	};
}
