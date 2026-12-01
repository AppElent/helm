import type { ConnectionsOverview, Route } from "@helm/core/connections";
import type { DeviceSummary } from "@helm/core/devices";
import type { Answer, Item } from "@helm/core/items";
import {
	DEFAULT_NOTIFICATION_SETTINGS,
	type NotificationSettings,
} from "@helm/core/notification-settings";
import { useMutation } from "convex/react";
import { useMemo } from "react";
import { api } from "../convex/api";
import type { HelmActions, HelmData } from "./helm-data";

/**
 * The signed-in source. Only `profiles` exists in Convex today; the items,
 * answers, settings and devices functions arrive with APP-1048 and replace
 * the empty reads and the not-yet-available writes below, one hook at a time.
 */
const NO_ITEMS: Item[] = [];
const NO_ANSWERS: Answer[] = [];
const NO_DEVICES: DeviceSummary[] = [];
const NO_ROUTES: Route[] = [];
const NO_CONNECTIONS: ConnectionsOverview = {
	connections: [],
	agents: [],
	perItemCallbacks: 0,
	mcpUrl: "https://helm.appelent.nl/mcp",
};
const SETTINGS: NotificationSettings = DEFAULT_NOTIFICATION_SETTINGS;

const notYet = async () => {
	throw new Error("Not available until APP-1048 lands.");
};

function useActions(): HelmActions {
	const setLocale = useMutation(api.profiles.setLocale);
	return useMemo(
		() => ({
			answer: notYet,
			reopen: notYet,
			resend: notYet,
			updateTriage: notYet,
			saveSettings: notYet,
			registerDevice: async () => {},
			setLiveActivityToken: async () => {},
			removeDevice: notYet,
			saveLocale: async (locale) => {
				await setLocale({ locale });
			},
			tryRoute: notYet,
		}),
		[setLocale],
	);
}

export const convexHelmData: HelmData = {
	useItems: () => NO_ITEMS,
	useAnswers: () => NO_ANSWERS,
	useSettings: () => SETTINGS,
	useDevices: () => NO_DEVICES,
	useConnections: () => NO_CONNECTIONS,
	useRoutes: () => NO_ROUTES,
	useUnreachableProvider: () => null,
	useActions,
};
