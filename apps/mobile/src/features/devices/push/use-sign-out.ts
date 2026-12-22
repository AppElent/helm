import { useClerk } from "@clerk/expo";
import { useConvex } from "convex/react";
import * as Notifications from "expo-notifications";
import { useCallback } from "react";
import { api } from "../../../convex/api";
import { getInstallationId } from "../identity/device-identity";

/**
 * Signs out so this phone stops getting the account's notifications
 * (APP-2016). First the server forgets this phone's token, which only
 * works while still signed in. Then the phone unregisters at Apple, so
 * even a token the server kept (offline, blocked, a registration still
 * under way) is refused, and Expo reports it gone. The next sign-in
 * registers again.
 */
/** How long sign-out waits for the server to forget this phone. */
export const RELEASE_WAIT_MS = 3_000;

export function useSignOut() {
	const { signOut } = useClerk();
	const convex = useConvex();
	return useCallback(async () => {
		// Offline, a mutation waits for the connection: never let that hold
		// up signing out. Unregistering below covers a release that is late.
		const release = getInstallationId().then((installationId) =>
			convex.mutation(api.devices.releasePush, { installationId }),
		);
		release.catch(() => undefined);
		await Promise.race([
			release,
			new Promise((resolve) => setTimeout(resolve, RELEASE_WAIT_MS)),
		]).catch(() => undefined);
		await Notifications.unregisterForNotificationsAsync().catch(
			() => undefined,
		);
		await signOut();
	}, [convex, signOut]);
}
