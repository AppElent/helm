import { useAuth } from "@clerk/expo";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import type { ReactNode } from "react";

// Static dot access: Metro inlines EXPO_PUBLIC_* at build time.
const CONVEX_URL = process.env.EXPO_PUBLIC_CONVEX_URL;
if (!CONVEX_URL) {
	throw new Error(
		"EXPO_PUBLIC_CONVEX_URL is not set. Run `pnpm env:apply local --only file`.",
	);
}

const convex = new ConvexReactClient(CONVEX_URL, {
	unsavedChangesWarning: false,
});

/** The same deployment and Clerk JWT template (`convex`) the web uses. */
export function ConvexProvider({ children }: { children: ReactNode }) {
	return (
		<ConvexProviderWithClerk client={convex} useAuth={useAuth}>
			{children}
		</ConvexProviderWithClerk>
	);
}
