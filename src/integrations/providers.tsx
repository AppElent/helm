import { enUS, nlNL } from "@clerk/localizations";
import { ClerkProvider, useAuth } from "@clerk/react";
import * as Sentry from "@sentry/react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { type ReactNode, useEffect } from "react";
import { clerkPublishableKey, convexUrl } from "../lib/env";
import { useI18n } from "../lib/i18n";

let convex: ConvexReactClient | undefined;
const clerkLocalization = { nl: nlNL, en: enUS };

/**
 * Clerk on the shared AppElent instance, and Convex authenticated through it
 * (docs/standards/auth.md). Both stay mounted above every gate; Clerk's own
 * screens follow the reader's language. The Convex client is made on first
 * mount, so the Playwright build (which skips these providers) needs no URL.
 */
export function AuthProviders({ children }: { children: ReactNode }) {
	const { locale } = useI18n();
	convex ??= new ConvexReactClient(convexUrl());
	return (
		<ClerkProvider
			publishableKey={clerkPublishableKey()}
			localization={clerkLocalization[locale]}
			signInUrl="/sign-in"
			afterSignOutUrl="/sign-in"
		>
			<ConvexProviderWithClerk client={convex} useAuth={useAuth}>
				<SentryUser />
				{children}
			</ConvexProviderWithClerk>
		</ClerkProvider>
	);
}

/** Reports carry the opaque Clerk user id only, cleared on sign-out. */
function SentryUser() {
	const { userId } = useAuth();
	useEffect(() => {
		Sentry.setUser(userId ? { id: userId } : null);
	}, [userId]);
	return null;
}
