import { Redirect, useRouter } from "expo-router";
import { useEffect } from "react";

/**
 * Where the Microsoft browser lands: `helm://sso-callback` (APP-1084).
 *
 * `useSSO()` reads that URL from the auth session and finishes the sign-in
 * itself, so this screen has nothing to do. It exists so the same deep link
 * never shows "Unmatched route" when it also reaches expo-router: it steps
 * back to the sign-in screen, or to the start on a cold launch, and the
 * sign-in route redirects into the app once the session is active.
 */
export default function SsoCallback() {
	const router = useRouter();
	const canGoBack = router.canGoBack();

	useEffect(() => {
		if (canGoBack) router.back();
	}, [canGoBack, router]);

	return canGoBack ? null : <Redirect href="/" />;
}
