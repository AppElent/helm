import { liveActivityProps } from "@helm/core/live-activity";
import type { EventSubscription } from "expo";
import type { LiveActivity } from "expo-widgets";
import { useEffect, useRef } from "react";
import { useHelmActions, useItems, useSettings } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { useNow } from "../../../ui/use-now";
import { getInstallationId } from "../identity/device-identity";
import { helmInboxActivity } from "./helm-inbox-activity";

type Props = Parameters<typeof helmInboxActivity.start>[0];

type Tracked = {
	activity: LiveActivity<Props> | null;
	tokens: EventSubscription | null;
	send: (
		activity: LiveActivity<Props>,
		pushToken: string | null,
	) => Promise<void>;
};

/** Registers the update token of an activity this app started or found. */
function watch(tracked: Tracked, activity: LiveActivity<Props>) {
	tracked.activity = activity;
	tracked.tokens?.remove();
	tracked.tokens = activity.addPushTokenListener(
		(event) =>
			void tracked.send(activity, event.pushToken).catch(() => undefined),
	);
	void activity
		.getPushToken()
		.then((token) => (token ? tracked.send(activity, token) : undefined))
		.catch(() => undefined);
}

/** Ends the activity and withdraws its update token. */
function end(tracked: Tracked) {
	const { activity } = tracked;
	tracked.tokens?.remove();
	tracked.tokens = null;
	tracked.activity = null;
	if (!activity) return;
	void activity.end("immediate").catch(() => undefined);
	void tracked.send(activity, null).catch(() => undefined);
}

/**
 * Keeps the Live Activity in step while the app runs: start it when items
 * wait and the setting is on, update it when the count or oldest changes,
 * end it at zero and on sign-out. The server does the same by push while the
 * app is closed (push-to-start and update tokens go to `devices`).
 */
export function useLiveActivity() {
	const { locale } = useI18n();
	const items = useItems();
	const settings = useSettings();
	const actions = useHelmActions();
	const now = useNow();
	const tracked = useRef<Tracked>({
		activity: null,
		tokens: null,
		send: async () => undefined,
	});
	tracked.current.send = async (activity, pushToken) => {
		const installationId = await getInstallationId();
		await actions.setLiveActivityToken({
			installationId,
			activityId: activity.getId(),
			pushToken,
		});
	};
	// null: nothing reconciled yet, so the first run also ends a leftover activity.
	const last = useRef<string | null>(null);

	useEffect(() => {
		if (items === undefined || settings === undefined) return;
		const props = settings.liveActivity
			? liveActivityProps(items, now, locale, settings.hiddenSections)
			: null;
		const serialized = props ? JSON.stringify(props) : "";
		if (serialized === last.current) return;
		last.current = serialized;
		const state = tracked.current;

		if (!state.activity) {
			try {
				const found = helmInboxActivity.getInstances()[0];
				if (found) watch(state, found);
			} catch (error) {
				// No ActivityKit (an old dev client): nothing to show.
				if (__DEV__) console.warn("Live Activity unavailable", error);
				return;
			}
		}
		if (!props) {
			end(state);
			return;
		}
		if (state.activity) {
			void state.activity.update(props).catch(() => undefined);
			return;
		}
		try {
			// No start URL: the views link to `props.url`, which follows each update.
			watch(state, helmInboxActivity.start(props));
		} catch (error) {
			// Live Activities are off for Helm in iOS Settings, or ActivityKit refused.
			if (__DEV__) console.warn("Live Activity did not start", error);
		}
	}, [items, settings, now, locale]);

	// Signing out unmounts the signed-in app: the activity must not show the old account.
	useEffect(() => {
		const state = tracked.current;
		return () => end(state);
	}, []);
}
