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
import { DeviceEventEmitter, type EmitterSubscription } from "react-native";

/**
 * The event Sentry's native shake detector sends (@sentry/react-native
 * feedback/ShakeToReportBug, `OnShakeEventName`). Sentry opens the form on
 * it; Helm listens too, to set what that report is about (APP-1834).
 */
export const SHAKE_EVENT = "rn_sentry_on_shake";

/** A modal still animates out after it unmounts; shake waits for that. */
export const DISMISS_SETTLE_MS = 600;

let blockers = 0;
let started = false;
let listening = false;
let pending: (() => void) | undefined;
let onShake: (() => void) | undefined;
let subscription: EmitterSubscription | undefined;

function sync() {
	const shouldListen = started && blockers === 0;
	if (shouldListen === listening) return;
	listening = shouldListen;
	if (shouldListen) {
		// Before Sentry's own listener, so Helm sees whether a form was
		// already open before Sentry shows one.
		if (onShake)
			subscription = DeviceEventEmitter.addListener(SHAKE_EVENT, onShake);
		Sentry.enableFeedbackOnShake();
	} else {
		Sentry.disableFeedbackOnShake();
		subscription?.remove();
		subscription = undefined;
	}
}

/**
 * Turns shake-to-report on. Call once, after `Sentry.init`. `shaken` runs on
 * every shake that opens the form, before the person can send it.
 */
export function startShakeToReport(shaken?: () => void) {
	onShake = shaken;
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
			if (blockers === 0 && pending) {
				const open = pending;
				pending = undefined;
				open();
			}
		}, DISMISS_SETTLE_MS);
	};
}

/**
 * Runs `open` once no modal is presented: now, or when the last blocker has
 * been released and its dismissal has settled. For opening the feedback form
 * from inside a modal that is closing.
 */
export function whenNothingPresented(open: () => void) {
	if (blockers === 0) open();
	else pending = open;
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
	pending = undefined;
	onShake = undefined;
	subscription?.remove();
	subscription = undefined;
}
