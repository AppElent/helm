import { enUS, nlNL } from "@clerk/localizations";
import { ClerkProvider, useAuth } from "@clerk/react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import type { ReactNode } from "react";
import { clerkPublishableKey, convexUrl } from "../lib/env";
import { useI18n } from "../lib/i18n";

const convex = new ConvexReactClient(convexUrl);
const clerkLocalization = { nl: nlNL, en: enUS };

/**
 * Clerk on the shared AppElent instance, and Convex authenticated through it
 * (docs/standards/auth.md). Both stay mounted above every gate; Clerk's own
 * screens follow the reader's language.
 */
export function AuthProviders({ children }: { children: ReactNode }) {
	const { locale } = useI18n();
	return (
		<ClerkProvider
			publishableKey={clerkPublishableKey}
			localization={clerkLocalization[locale]}
			signInUrl="/sign-in"
			afterSignOutUrl="/sign-in"
		>
			<ConvexProviderWithClerk client={convex} useAuth={useAuth}>
				{children}
			</ConvexProviderWithClerk>
		</ClerkProvider>
	);
}
