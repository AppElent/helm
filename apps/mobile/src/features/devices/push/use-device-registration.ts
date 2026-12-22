import type { DeviceRegistration } from "@helm/core/devices";
import { wantsPushPermission } from "@helm/core/notification-settings";
import { isSectionKey } from "@helm/core/sections";
import {
	getIosPushNotificationServiceEnvironmentAsync,
	nativeApplicationVersion,
} from "expo-application";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { addPushToStartTokenListener } from "expo-widgets";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { useHelmActions, useSettings } from "../../../data/helm-data";
import {
	getDevicePublicKey,
	getInstallationId,
} from "../identity/device-identity";
import { isSigningOut, onRegisterAgain } from "./sign-out-gate";

Notifications.setNotificationHandler({
	handleNotification: async () => ({
		shouldShowBanner: true,
		shouldShowList: true,
		shouldPlaySound: false,
		shouldSetBadge: true,
	}),
});

/**
 * Asks iOS for permission once a section or Triaged wants alerts. Returns the
 * Expo push token: the server sends through Expo's push service (APP-2016).
 */
export async function ensurePushPermission(): Promise<string | null> {
	let status = (await Notifications.getPermissionsAsync()).status;
	if (status === "undetermined") {
		status = (await Notifications.requestPermissionsAsync()).status;
	}
	if (status !== "granted") return null;
	const projectId = Constants.expoConfig?.extra?.eas?.projectId as
		| string
		| undefined;
	return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

/**
 * Keeps this iPhone's `devices` row current (APP-1048 owns the table): push
 * token once alerts are wanted, the Live Activity push-to-start token, and the
 * Secure Enclave public key. Also opens the item a notification is about.
 */
export function useDeviceRegistration() {
	const actions = useHelmActions();
	const settings = useSettings();
	const router = useRouter();
	const [startToken, setStartToken] = useState<string | null>(null);
	const wantsPush = settings ? wantsPushPermission(settings) : false;

	useEffect(() => {
		const subscription = addPushToStartTokenListener((event) =>
			setStartToken(event.activityPushToStartToken),
		);
		return () => subscription.remove();
	}, []);

	// Register again on return to the app: alerts may have been allowed in iOS
	// Settings, or APNs may have a new token. (No push-token listener: fetching
	// the token fires it, which would loop.)
	const [refresh, setRefresh] = useState(0);
	useEffect(() => {
		const state = AppState.addEventListener("change", (next) => {
			if (next === "active") setRefresh((n) => n + 1);
		});
		return () => state.remove();
	}, []);
	useEffect(() => onRegisterAgain(() => setRefresh((n) => n + 1)), []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `refresh` only re-runs the registration.
	useEffect(() => {
		let cancelled = false;
		void (async () => {
			const [installationId, publicKey, environment, pushToken] =
				await Promise.all([
					getInstallationId(),
					getDevicePublicKey().catch(() => null),
					getIosPushNotificationServiceEnvironmentAsync().catch(() => null),
					wantsPush
						? ensurePushPermission().catch(() => null)
						: Promise.resolve(null),
				]);
			// Never write the token back while a sign-out releases it.
			if (cancelled || isSigningOut()) return;
			const registration: DeviceRegistration = {
				installationId,
				name: Constants.deviceName ?? "iPhone",
				platform: "ios",
				appVersion: nativeApplicationVersion ?? "0",
				apnsEnvironment:
					environment === "production" ? "production" : "development",
				pushToken,
				liveActivityStartToken: startToken,
				publicKey,
			};
			await actions.registerDevice(registration);
		})().catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [actions, wantsPush, startToken, refresh]);

	const response = Notifications.useLastNotificationResponse();
	useEffect(() => {
		const data = response?.notification.request.content.data;
		if (typeof data?.itemId === "string") {
			router.push({ pathname: "/item/[id]", params: { id: data.itemId } });
		} else if (isSectionKey(data?.section)) {
			// A summary of several new items opens their section.
			router.push({
				pathname: "/secties/[section]",
				params: { section: data.section },
			});
		}
	}, [response, router]);
}
