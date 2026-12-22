/**
 * Keeps registration and sign-out apart (APP-2016). While a sign-out is
 * under way, no registration may write this phone's push token back after
 * the release. When the person stays after all, registration runs again once
 * the release settles, so a release that lands late cannot leave them
 * without notifications.
 */
let signingOut = false;
const listeners = new Set<() => void>();

export function isSigningOut() {
	return signingOut;
}

export function beginSignOut() {
	signingOut = true;
}

/** Ends a sign-out the person cancelled; registers again after `release`. */
export function cancelSignOut(release: Promise<unknown>) {
	signingOut = false;
	const again = () => {
		for (const listener of listeners) listener();
	};
	again();
	void release.then(again, again);
}

/** Ends a finished sign-out: the next account registers as usual. */
export function endSignOut() {
	signingOut = false;
}

export function onRegisterAgain(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
