import { useAuth, useClerk, useUser } from "@clerk/expo";
import { accessState, CONNECT_TIMEOUT_MS } from "@helm/core/access";
import { useConvexAuth, useMutation } from "convex/react";
import { getCalendars } from "expo-localization";
import { Redirect } from "expo-router";
import { Fragment, type ReactNode, useState } from "react";
import { api } from "../../../convex/api";
import { useQuery } from "../../../convex/query-cache";
import { deviceLocale, useMessages } from "../../../i18n";
import { PrimaryButton } from "../../../ui/primary-button";
import { StatusScreen } from "./status-screen";
import { useProfileSync } from "./use-profile-sync";
import { useTimedOut } from "./use-timed-out";

/**
 * Signed in and on the allowlist, or nothing. The server decides access
 * (`profiles.viewer`); this only picks the screen for its answer.
 */
export function AccessGate({ children }: { children: ReactNode }) {
	const t = useMessages();
	const { isLoaded, isSignedIn, userId } = useAuth();
	const { isAuthenticated } = useConvexAuth();
	const { user } = useUser();
	const clerk = useClerk();
	const viewer = useQuery(api.profiles.viewer, isAuthenticated ? {} : "skip");
	const restart = useMutation(api.profiles.restart);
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
	// From the server, so a restart or an account switch cannot forget it.
	const deleted =
		state === "ready" && viewer?.status === "allowed" && viewer.deleted;
	useProfileSync(
		state === "ready" && viewer?.status === "allowed"
			? viewer.profile
			: undefined,
		user?.fullName ?? undefined,
		deleted,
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
					<PrimaryButton
						label={t.auth.signOut}
						onPress={() => clerk.signOut()}
					/>
				</StatusScreen>
			);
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
			// Deleted here or elsewhere: render nothing that writes (devices,
			// settings) and offer the way out (APP-1953).
			if (deleted)
				return (
					<StatusScreen
						title={t.accountData.deletedTitle}
						body={t.accountData.deletedBody}
					>
						<PrimaryButton
							label={t.accountData.restart}
							onPress={() =>
								void restart({
									locale: deviceLocale(),
									timezone: getCalendars()[0]?.timeZone ?? undefined,
									name: user?.fullName ?? undefined,
									deletedAt:
										viewer?.status === "allowed" ? (viewer.deletedAt ?? 0) : 0,
								}).catch(() => undefined)
							}
						/>
						<PrimaryButton
							label={t.auth.signOut}
							variant="secondary"
							onPress={() => clerk.signOut()}
						/>
					</StatusScreen>
				);
			// Keyed by account: another user starts with fresh data and caches.
			return <Fragment key={userId}>{children}</Fragment>;
		default:
			return <StatusScreen busy />;
	}
}
