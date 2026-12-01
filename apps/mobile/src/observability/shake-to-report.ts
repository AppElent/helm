/**
 * Shake to report a problem, but never over a modal.
 *
 * Sentry's feedback form is a React Native `Modal` mounted at the app root, so
 * iOS presents it from the root view controller. While another controller is
 * already presented there (Instellingen is a modal), UIKit refuses the second
 * presentation and only the form's backdrop shows, with no way to close it. So
 * the shake listener runs only while nothing is presented: a modal holds a
 * blocker for as long as it is mounted.
 */
import * as Sentry from "@sentry/react-native";
import { useEffect } from "react";

/** A modal still animates out after it unmounts; shake waits for that. */
export const DISMISS_SETTLE_MS = 600;

let blockers = 0;
let started = false;
let listening = false;

function sync() {
	const shouldListen = started && blockers === 0;
	if (shouldListen === listening) return;
	listening = shouldListen;
	if (shouldListen) Sentry.enableFeedbackOnShake();
	else Sentry.disableFeedbackOnShake();
}

/** Turns shake-to-report on. Call once, after `Sentry.init`. */
export function startShakeToReport() {
	started = true;
	sync();
}

/**
 * Pauses shake-to-report until the returned release runs, then for
 * `DISMISS_SETTLE_MS` more. Release is idempotent.
 */
export function holdShakeToReport(): () => void {
	blockers += 1;
	sync();
	let released = false;
	return () => {
		if (released) return;
		released = true;
		setTimeout(() => {
			// Clamped: a Fast Refresh of this module resets the count under
			// still-held blockers.
			blockers = Math.max(0, blockers - 1);
			sync();
		}, DISMISS_SETTLE_MS);
	};
}

/** Pauses shake-to-report while the calling modal is mounted. */
export function useShakeToReportBlocker() {
	useEffect(() => holdShakeToReport(), []);
}

/** Test-only: forget all state between tests. */
export function resetShakeToReportForTests() {
	blockers = 0;
	started = false;
	listening = false;
}
