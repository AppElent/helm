import { useAuth, useClerk, useUser } from "@clerk/expo";
import { accessState, CONNECT_TIMEOUT_MS } from "@helm/core/access";
import { useConvexAuth } from "convex/react";
import { Redirect } from "expo-router";
import { Fragment, type ReactNode, useState } from "react";
import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { useMessages } from "../../../i18n";
import { PrimaryButton } from "../../../ui/primary-button";
import { StatusScreen } from "./status-screen";
import { useProfileSync } from "./use-profile-sync";
import { useTimedOut } from "./use-timed-out";

/**
 * Signed in, with a Convex session for this very account, or nothing. Every
 * signed-in account has its own Helm (APP-1946); this only picks the screen.
 */
export function AccessGate({ children }: { children: ReactNode }) {
	const t = useMessages();
	const { isLoaded, isSignedIn, userId } = useAuth();
	const { isAuthenticated } = useConvexAuth();
	const { user } = useUser();
	const clerk = useClerk();
	const viewer = useQuery(api.profiles.viewer, isAuthenticated ? {} : "skip");
	const [attempt, setAttempt] = useState(0);
	const input = {
		clerkLoaded: isLoaded,
		clerkFailed: clerk.status === "error",
		signedIn: isSignedIn === true,
		clerkUserId: userId,
		convexAuthenticated: isAuthenticated,
		viewer,
	};
	const pending = accessState({ ...input, timedOut: false });
	const timedOut = useTimedOut(
		pending === "loading" || pending === "connecting",
		CONNECT_TIMEOUT_MS,
		attempt,
	);
	const state = accessState({ ...input, timedOut });
	// Profile writes wait until the server answered for this very account.
	useProfileSync(
		state === "ready" ? viewer?.profile : undefined,
		user?.fullName ?? undefined,
	);

	switch (state) {
		case "signedOut":
			return <Redirect href="/sign-in" />;
		case "failed":
			return (
				<StatusScreen title={t.auth.stalledTitle} body={t.auth.stalledBody}>
					<PrimaryButton
						label={t.common.retry}
						onPress={() => setAttempt((n) => n + 1)}
					/>
					{isSignedIn ? (
						<PrimaryButton
							label={t.auth.signOut}
							variant="secondary"
							onPress={() => clerk.signOut()}
						/>
					) : null}
				</StatusScreen>
			);
		case "ready":
			// Keyed by account: another user starts with fresh data and caches.
			return <Fragment key={userId}>{children}</Fragment>;
		default:
			return <StatusScreen busy />;
	}
}
