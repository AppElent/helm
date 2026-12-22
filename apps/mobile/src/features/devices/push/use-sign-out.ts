import { useClerk } from "@clerk/expo";
import { useConvex } from "convex/react";
import * as Notifications from "expo-notifications";
import { useCallback } from "react";
import { Alert } from "react-native";
import { api } from "../../../convex/api";
import { useMessages } from "../../../i18n";
import { getInstallationId } from "../identity/device-identity";
import { beginSignOut, cancelSignOut, endSignOut } from "./sign-out-gate";

/** How long sign-out waits for the server to forget this phone. */
export const RELEASE_WAIT_MS = 3_000;

/**
 * Signs out so this phone stops getting the account's notifications
 * (APP-2016). Only a signed-in caller can make the server forget this
 * phone's token, so sign-out waits for that. When Helm cannot be reached in
 * time or refuses, the person chooses: stay, or sign out knowing this iPhone
 * may keep the account's notifications until the next sign-in on it releases
 * them.
 * The phone also unregisters at Apple, which stops them until iOS registers
 * the app again.
 */
export function useSignOut() {
	const { signOut } = useClerk();
	const convex = useConvex();
	const t = useMessages();
	return useCallback(async () => {
		beginSignOut();
		const release = getInstallationId().then((installationId) =>
			convex.mutation(api.devices.releasePush, { installationId }),
		);
		// Offline, a mutation waits for the connection: never forever. Only a
		// release that went through counts; a refusal leaves the token.
		let timer: ReturnType<typeof setTimeout> | undefined;
		const released = await Promise.race([
			release.then(
				() => true,
				() => false,
			),
			new Promise<false>((resolve) => {
				timer = setTimeout(() => resolve(false), RELEASE_WAIT_MS);
			}),
		]);
		clearTimeout(timer);
		if (!released) {
			const copy = t.auth.signOutOffline;
			const anyway = await new Promise<boolean>((resolve) =>
				Alert.alert(copy.title, copy.body, [
					{ text: copy.cancel, style: "cancel", onPress: () => resolve(false) },
					{
						text: copy.anyway,
						style: "destructive",
						onPress: () => resolve(true),
					},
				]),
			);
			if (!anyway) {
				cancelSignOut(release);
				return false;
			}
		}
		try {
			await Notifications.unregisterForNotificationsAsync().catch(
				() => undefined,
			);
			await signOut();
			return true;
		} finally {
			endSignOut();
		}
	}, [convex, signOut, t]);
}
