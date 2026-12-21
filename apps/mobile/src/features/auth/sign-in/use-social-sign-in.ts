import { useClerk } from "@clerk/expo";
import { useSignInWithApple } from "@clerk/expo/apple";
import { useSSO } from "@clerk/expo/experimental";
import { useCallback, useRef, useState } from "react";
import { APP_SCHEME } from "../../../app-scheme";
import type { Messages } from "../../../i18n";
import { runSocialSignIn, type SocialProvider } from "./social-sign-in";

type ErrorKey = keyof Messages["auth"]["errors"];

/**
 * The screen's side of `runSocialSignIn`: which provider is running, and the
 * message to show when one stops short. A cancel clears the message and frees
 * the buttons; a sign-in keeps them busy until the screen unmounts.
 */
export function useSocialSignIn() {
	const { startSSOFlow } = useSSO();
	const { startAppleAuthenticationFlow } = useSignInWithApple();
	const clerk = useClerk();
	const [pending, setPending] = useState<SocialProvider | null>(null);
	const [error, setError] = useState<ErrorKey | null>(null);
	// A synchronous lock: two taps in the same frame both see `pending` null.
	const running = useRef(false);

	const start = useCallback(
		async (provider: SocialProvider) => {
			if (running.current) return;
			running.current = true;
			setPending(provider);
			setError(null);
			const outcome = await runSocialSignIn(provider, {
				startApple: () => startAppleAuthenticationFlow(),
				startSSO: (params) => startSSOFlow(params),
				before: {
					signIn: clerk.client?.signIn?.id,
					signUp: clerk.client?.signUp?.id,
				},
				scheme: APP_SCHEME,
			});
			running.current = false;
			if (outcome === "signedIn") return;
			setPending(null);
			if (outcome === "incomplete") setError("socialIncomplete");
			if (outcome === "failed") setError("failed");
		},
		[startSSOFlow, startAppleAuthenticationFlow, clerk],
	);

	return { start, pending, error };
}
