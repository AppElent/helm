import { useAuth, useClerk, useUser } from "@clerk/expo";
import { accessState } from "@helm/core/access";
import { useConvexAuth } from "convex/react";
import { Redirect } from "expo-router";
import type { ReactNode } from "react";
import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { useMessages } from "../../../i18n";
import { PrimaryButton } from "../../../ui/primary-button";
import { StatusScreen } from "./status-screen";
import { useProfileSync } from "./use-profile-sync";

/**
 * Signed in and on the allowlist, or nothing. The server decides access
 * (`profiles.viewer`); this only picks the screen for its answer.
 */
export function AccessGate({ children }: { children: ReactNode }) {
	const t = useMessages();
	const { isLoaded, isSignedIn } = useAuth();
	const { isAuthenticated } = useConvexAuth();
	const { user } = useUser();
	const { signOut } = useClerk();
	const viewer = useQuery(api.profiles.viewer, isAuthenticated ? {} : "skip");
	const state = accessState({
		clerkLoaded: isLoaded,
		signedIn: isSignedIn === true,
		convexAuthenticated: isAuthenticated,
		viewer,
	});
	useProfileSync(
		viewer?.status === "allowed" ? viewer.profile : undefined,
		user?.fullName ?? undefined,
	);

	switch (state) {
		case "signedOut":
			return <Redirect href="/sign-in" />;
		case "notAllowed":
			return (
				<StatusScreen
					title={t.auth.notAllowedTitle}
					body={t.auth.notAllowedBody}
				>
					<PrimaryButton label={t.auth.signOut} onPress={() => signOut()} />
				</StatusScreen>
			);
		case "ready":
			return children;
		default:
			return <StatusScreen busy />;
	}
}
