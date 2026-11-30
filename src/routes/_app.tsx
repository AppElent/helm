import { useAuth, useUser } from "@clerk/react";
import { accessState } from "@helm/core/access";
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { api } from "../../convex/_generated/api";
import { AppShell } from "../components/AppShell";
import { PrimaryButton, StatusScreen } from "../components/StatusScreen";
import { useI18n } from "../lib/i18n";

export const Route = createFileRoute("/_app")({ component: AppGate });

/**
 * Everything signed in sits behind this gate. Navigation follows Clerk;
 * protected data follows Convex (docs/standards/auth.md), so a session that
 * Convex has not accepted yet shows "connecting", never a bounce to sign-in.
 * The server refuses accounts that are not invited; this screen only says so.
 */
function AppGate() {
	const { isLoaded, isSignedIn } = useAuth();
	const { isAuthenticated } = useConvexAuth();
	const viewer = useQuery(api.profiles.viewer, isAuthenticated ? {} : "skip");
	const navigate = useNavigate();
	const { messages, locale } = useI18n();
	const state = accessState({
		clerkLoaded: isLoaded,
		signedIn: isSignedIn,
		convexAuthenticated: isAuthenticated,
		viewer,
	});

	useEffect(() => {
		if (state === "signedOut") void navigate({ to: "/sign-in" });
	}, [state, navigate]);

	if (state === "signedOut") return null;
	if (state === "loading" || state === "connecting") {
		return <StatusScreen title={messages.common.loading} busy />;
	}
	if (state === "notAllowed") return <NotAllowed />;
	return (
		<ProfileSync
			profileLocale={
				viewer?.status === "allowed" ? viewer.profile?.locale : undefined
			}
			hasProfile={viewer?.status === "allowed" && viewer.profile !== null}
			locale={locale}
		>
			<AppShell>
				<Outlet />
			</AppShell>
		</ProfileSync>
	);
}

/**
 * Creates the profile on first sign-in with the current (browser) language,
 * and afterwards makes the saved `profiles.locale` the language on this
 * device, so a choice made on the phone holds here too.
 */
function ProfileSync({
	hasProfile,
	profileLocale,
	locale,
	children,
}: {
	hasProfile: boolean;
	profileLocale: string | undefined;
	locale: "nl" | "en";
	children: React.ReactNode;
}) {
	const ensure = useMutation(api.profiles.ensure);
	const { setLocale } = useI18n();
	const { user } = useUser();
	const asked = useRef(false);

	useEffect(() => {
		if (hasProfile || asked.current) return;
		asked.current = true;
		void ensure({
			locale,
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			name: user?.fullName ?? undefined,
		}).catch(() => {
			asked.current = false;
		});
	}, [hasProfile, ensure, locale, user]);

	useEffect(() => {
		if (
			(profileLocale === "nl" || profileLocale === "en") &&
			profileLocale !== locale
		) {
			setLocale(profileLocale);
		}
	}, [profileLocale, locale, setLocale]);

	return children;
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
