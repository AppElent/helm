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
export function useSignOut() {
	const { signOut } = useClerk();
	const convex = useConvex();
	return useCallback(async () => {
		await getInstallationId()
			.then((installationId) =>
				convex.mutation(api.devices.releasePush, { installationId }),
			)
			.catch(() => undefined);
		await Notifications.unregisterForNotificationsAsync().catch(
			() => undefined,
		);
		await signOut();
	}, [convex, signOut]);
}
