import { Redirect, useRouter } from "expo-router";
import { useEffect } from "react";

/**
 * Where the Microsoft browser lands: `helm://sso-callback` (APP-1084).
 *
 * On iOS the auth session catches that URL itself and `useSSO()` finishes
 * the sign-in, so this route normally never renders. It is a fallback for a
 * stray `helm://sso-callback` link, which would otherwise show "Unmatched
 * route": it steps back, or goes to the start on a cold launch.
 */
export default function SsoCallback() {
	const router = useRouter();
	const canGoBack = router.canGoBack();

	useEffect(() => {
		if (canGoBack) router.back();
	}, [canGoBack, router]);

	return canGoBack ? null : <Redirect href="/" />;
}
