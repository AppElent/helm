import { SignIn, useAuth } from "@clerk/react";
import { PRIVACY_PATH } from "@helm/core/account";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { HelmMark } from "../components/HelmMark";
import { useMessages } from "../lib/i18n";

export const Route = createFileRoute("/sign-in")({ component: SignInPage });

/**
 * Clerk's own sign-in, on the shared AppElent instance. There is no sign-up
 * link: Helm is invite-only, and an AppElent account that is not on the
 * allowlist lands on "Nog geen toegang" after signing in.
 */
function SignInPage() {
	const { app, privacy } = useMessages();
	const { isLoaded, isSignedIn } = useAuth();
	const navigate = useNavigate();

	useEffect(() => {
		if (isLoaded && isSignedIn) void navigate({ to: "/" });
	}, [isLoaded, isSignedIn, navigate]);

	return (
		<main className="grid min-h-svh place-items-center bg-bg px-4 py-8 text-ink">
			<div className="grid justify-items-center gap-6">
				<div className="grid justify-items-center gap-1 text-center">
					<span className="text-accent-text">
						<HelmMark size={36} />
					</span>
					<h1 className="m-0 text-[22px] font-semibold">{app.name}</h1>
					<p className="m-0 text-sm text-ink-2">{app.tagline}</p>
				</div>
				<SignIn
					routing="hash"
					forceRedirectUrl="/"
					appearance={{ elements: { footerAction: { display: "none" } } }}
				/>
				<Link
					to={PRIVACY_PATH}
					className="text-[13px] text-ink-2 underline-offset-2 hover:text-ink hover:underline"
				>
					{privacy.link}
				</Link>
			</div>
		</main>
	);
}
