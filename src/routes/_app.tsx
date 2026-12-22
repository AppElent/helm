import { useAuth, useClerk, useUser } from "@clerk/react";
import { accessState, CONNECT_TIMEOUT_MS } from "@helm/core/access";
import { type Locale, savedLocaleToApply } from "@helm/core/i18n";
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { PrimaryButton, StatusScreen } from "../components/StatusScreen";
import { HelmApp } from "../features/shell/HelmApp";
import { ClerkSession } from "../integrations/clerk-session";
import { isE2E } from "../lib/env";
import { browserLocale, useI18n } from "../lib/i18n";
import { followsSystemLocale } from "../lib/i18n/system";
import { SessionProvider, stubSession } from "../lib/session";
import { useTimedOut } from "../lib/useTimedOut";

export const Route = createFileRoute("/_app")({
	component: isE2E ? E2EGate : AppGate,
});

/** The Playwright build: a stub session over the demo data, no Clerk or Convex. */
function E2EGate() {
	const [session] = useState(() => stubSession());
	return (
		<SessionProvider value={session}>
			<HelmApp>
				<Outlet />
			</HelmApp>
		</SessionProvider>
	);
}

/**
 * Everything signed in sits behind this gate. Navigation follows Clerk;
 * protected data follows Convex (docs/standards/auth.md), so a session that
 * Convex has not accepted yet shows "connecting", never a bounce to sign-in.
 * The server refuses accounts that are not invited; this screen only says so.
 */
function AppGate() {
	const { isLoaded, isSignedIn, userId } = useAuth();
	const { status: clerkStatus } = useClerk();
	const { isAuthenticated } = useConvexAuth();
	const viewer = useQuery(api.profiles.viewer, isAuthenticated ? {} : "skip");
	const navigate = useNavigate();
	const { messages } = useI18n();
	const input = {
		clerkLoaded: isLoaded,
		clerkFailed: clerkStatus === "error",
		signedIn: isSignedIn,
		clerkUserId: userId,
		convexAuthenticated: isAuthenticated,
		viewer,
	};
	const pending = accessState({ ...input, timedOut: false });
	const timedOut = useTimedOut(
		pending === "loading" || pending === "connecting",
		CONNECT_TIMEOUT_MS,
	);
	const state = accessState({ ...input, timedOut });
	const hasProfile = viewer?.status === "allowed" && viewer.profile !== null;
	// From the server, so a reload or an account switch cannot forget it.
	const deletedAt =
		viewer?.status === "allowed" && viewer.deleted
			? (viewer.deletedAt ?? 0)
			: undefined;

	useEffect(() => {
		if (state === "signedOut") void navigate({ to: "/sign-in" });
	}, [state, navigate]);

	if (state === "signedOut") return null;
	if (state === "loading" || state === "connecting") {
		return <StatusScreen title={messages.common.loading} busy />;
	}
	if (state === "failed") return <ConnectFailed />;
	if (state === "notAllowed") return <NotAllowed />;
	return (
		<ProfileSync
			profileLocale={
				viewer?.status === "allowed" ? viewer.profile?.locale : undefined
			}
			hasProfile={hasProfile}
			deletedAt={deletedAt}
		>
			<ClerkSession>
				{/* Keyed by account: another user starts with fresh data and caches. */}
				<HelmApp key={userId}>
					<Outlet />
				</HelmApp>
			</ClerkSession>
		</ProfileSync>
	);
}

/**
 * Creates the profile on first sign-in with the browser's own language (not
 * the cookie, which may hold the previous account's choice), and afterwards
 * makes the saved `profiles.locale` the language on this device, so a choice
 * made on the phone holds here too. Only a change of the saved value moves
 * the screen, so a choice being saved here is not undone by the old value.
 */
function ProfileSync({
	hasProfile,
	deletedAt,
	profileLocale,
	children,
}: {
	hasProfile: boolean;
	/** When the account deleted its Helm data (APP-1953), if it did. */
	deletedAt: number | undefined;
	profileLocale: Locale | undefined;
	children: React.ReactNode;
}) {
	const ensure = useMutation(api.profiles.ensure);
	const { setLocale } = useI18n();
	const { user } = useUser();
	const asked = useRef(false);
	const deleted = deletedAt !== undefined;
	const lastSaved = useRef<Locale | undefined>(undefined);

	useEffect(() => {
		// After a deletion only the user's own Start again creates it.
		if (hasProfile || asked.current || deleted) return;
		asked.current = true;
		void ensure({
			locale: browserLocale(),
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			name: user?.fullName ?? undefined,
		}).catch(() => {
			asked.current = false;
		});
	}, [hasProfile, ensure, user, deleted]);

	useEffect(() => {
		const next = savedLocaleToApply(lastSaved.current, profileLocale);
		lastSaved.current = profileLocale ?? lastSaved.current;
		// "Systeem" on this device: the browser decides, not the profile.
		if (next && !followsSystemLocale()) setLocale(next);
	}, [profileLocale, setLocale]);

	// Deleted here or in another tab or app: show nothing that writes
	// (APP-1953), only the way out.
	if (deleted) return <DataDeleted deletedAt={deletedAt} />;
	return children;
}

/** The account deleted its Helm data: start again empty, or sign out. */
function DataDeleted({ deletedAt }: { deletedAt: number }) {
	const { signOut } = useAuth();
	const { user } = useUser();
	const restart = useMutation(api.profiles.restart);
	const [busy, setBusy] = useState(false);
	const { accountData, auth } = useI18n().messages;
	return (
		<StatusScreen
			title={accountData.deletedTitle}
			body={accountData.deletedBody}
			action={
				<div className="flex flex-wrap justify-center gap-2">
					<PrimaryButton
						disabled={busy}
						onClick={() => {
							setBusy(true);
							void restart({
								locale: browserLocale(),
								timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
								name: user?.fullName ?? undefined,
								deletedAt,
							})
								// A newer deletion: the viewer updates and the button
								// then names it.
								.catch(() => undefined)
								.finally(() => setBusy(false));
						}}
					>
						{accountData.restart}
					</PrimaryButton>
					<button
						type="button"
						onClick={() => void signOut({ redirectUrl: "/sign-in" })}
						className="min-h-10 rounded-[var(--radius-control)] border border-line-2 px-4 text-sm font-medium text-ink hover:bg-surface-2"
					>
						{auth.signOut}
					</button>
				</div>
			}
		/>
	);
}

/** Clerk or Convex did not answer in time: reload, or sign out and start over. */
function ConnectFailed() {
	const { signOut } = useAuth();
	const { auth, common } = useI18n().messages;
	return (
		<StatusScreen
			title={auth.stalledTitle}
			body={auth.stalledBody}
			action={
				<div className="flex flex-wrap justify-center gap-2">
					<PrimaryButton onClick={() => window.location.reload()}>
						{common.reload}
					</PrimaryButton>
					<button
						type="button"
						onClick={() => void signOut({ redirectUrl: "/sign-in" })}
						className="min-h-10 rounded-[var(--radius-control)] border border-line-2 px-4 text-sm font-medium text-ink hover:bg-surface-2"
					>
						{auth.signOut}
					</button>
				</div>
			}
		/>
	);
}

function NotAllowed() {
	const { signOut } = useAuth();
	const { auth } = useI18n().messages;
	return (
		<StatusScreen
			title={auth.notAllowedTitle}
			body={auth.notAllowedBody}
			action={
				<PrimaryButton
					onClick={() => void signOut({ redirectUrl: "/sign-in" })}
				>
					{auth.signOut}
				</PrimaryButton>
			}
		/>
	);
}
