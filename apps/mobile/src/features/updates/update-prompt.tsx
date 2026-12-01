import * as Updates from "expo-updates";
import { useEffect, useRef } from "react";
import { Alert, AppState } from "react-native";
import { useMessages } from "../../i18n";

/** Checks on resume at most this often. */
export const RESUME_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Offers a restart once an over-the-air update has downloaded
 * (docs/standards/mobile-distribution.md § Updates). expo-updates applies a
 * download only on the next cold start, and a phone that is never force-quit
 * may not cold-start for weeks; Helm never restarts by itself, because a
 * reload would interrupt an answer. It also looks for an update when the app
 * comes back to the foreground, at most hourly.
 */
export function UpdatePrompt() {
	const t = useMessages();
	const { isUpdatePending, downloadedUpdate } = Updates.useUpdates();
	const prompted = useRef<string | undefined>(undefined);

	useEffect(() => {
		if (!Updates.isEnabled || !isUpdatePending) return;
		const id = downloadedUpdate?.updateId ?? "pending";
		// Once per downloaded update: "Later" means until the next one.
		if (prompted.current === id) return;
		prompted.current = id;
		Alert.alert(t.appUpdate.title, t.appUpdate.body, [
			{ text: t.appUpdate.later, style: "cancel" },
			{
				text: t.appUpdate.restart,
				isPreferred: true,
				onPress: () => void Updates.reloadAsync().catch(() => undefined),
			},
		]);
	}, [isUpdatePending, downloadedUpdate, t]);

	useEffect(() => {
		if (!Updates.isEnabled) return;
		let lastCheck = Date.now();
		const subscription = AppState.addEventListener("change", (state) => {
			if (state !== "active") return;
			if (Date.now() - lastCheck < RESUME_CHECK_INTERVAL_MS) return;
			lastCheck = Date.now();
			Updates.checkForUpdateAsync()
				.then((result) =>
					result.isAvailable ? Updates.fetchUpdateAsync() : undefined,
				)
				// Offline or no update server: try again on a later resume.
				.catch(() => undefined);
		});
		return () => subscription.remove();
	}, []);

	return null;
}
