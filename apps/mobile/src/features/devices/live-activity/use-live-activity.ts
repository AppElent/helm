import { liveActivityProps } from "@helm/core/live-activity";
import type { EventSubscription } from "expo";
import type { LiveActivity } from "expo-widgets";
import { useEffect, useRef } from "react";
import { APP_SCHEME } from "../../../app-scheme";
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
	// A token that arrives after `end` must not undo its null.
	const publish = (token: string | null) => {
		if (tracked.activity === activity && token)
			void tracked.send(activity, token).catch(() => undefined);
	};
	tracked.tokens = activity.addPushTokenListener((event) =>
		publish(event.pushToken),
	);
	void activity
		.getPushToken()
		.then(publish)
		.catch(() => undefined);
}

/**
 * Ends Helm's activities and withdraws their update tokens, including one a
 * push replaced while the app was suspended.
 */
function end(tracked: Tracked) {
	tracked.tokens?.remove();
	tracked.tokens = null;
	const all = new Set<LiveActivity<Props>>();
	if (tracked.activity) all.add(tracked.activity);
	try {
		for (const activity of helmInboxActivity.getInstances()) all.add(activity);
	} catch {
		// No ActivityKit: only the tracked one, if any.
	}
	tracked.activity = null;
	for (const activity of all) {
		void activity.end("immediate").catch(() => undefined);
		void tracked.send(activity, null).catch(() => undefined);
	}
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
			? liveActivityProps(items, now, locale, {
					scheme: APP_SCHEME,
					hiddenSections: settings.hiddenSections,
				})
			: null;
		const serialized = props ? JSON.stringify(props) : "";
		if (serialized === last.current) return;
		last.current = serialized;
		const state = tracked.current;

		let running: LiveActivity<Props>[];
		try {
			running = helmInboxActivity.getInstances();
		} catch (error) {
			// No ActivityKit (an old dev client): nothing to show.
			if (__DEV__) console.warn("Live Activity unavailable", error);
			return;
		}
		if (!props) {
			end(state);
			return;
		}
		// Adopt a leftover activity, or the one a push started while the app was suspended.
		const tracking = state.activity?.getId();
		if (!running.some((activity) => activity.getId() === tracking)) {
			state.activity = null;
			const found = running[0];
			if (found) watch(state, found);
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
