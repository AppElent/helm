import { liveActivityProps } from "@helm/core/live-activity";
import type { LiveActivity } from "expo-widgets";
import { useEffect, useRef } from "react";
import { useHelmActions, useItems, useSettings } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { useNow } from "../../../ui/use-now";
import { getInstallationId } from "../identity/device-identity";
import { helmInboxActivity } from "./helm-inbox-activity";

type Props = Parameters<typeof helmInboxActivity.start>[0];

/**
 * Keeps the Live Activity in step while the app runs: start it when items
 * wait and the setting is on, update it when the count or oldest changes,
 * end it at zero. The server does the same by push while the app is closed
 * (push-to-start and update tokens go to `devices`).
 */
export function useLiveActivity() {
	const { locale } = useI18n();
	const items = useItems();
	const settings = useSettings();
	const actions = useHelmActions();
	const now = useNow();
	const current = useRef<LiveActivity<Props> | null>(null);
	const last = useRef<string>("");

	useEffect(() => {
		if (items === undefined || settings === undefined) return;
		const props = settings.liveActivity
			? liveActivityProps(items, now, locale)
			: null;
		const serialized = props ? JSON.stringify(props) : "";
		if (serialized === last.current) return;
		last.current = serialized;

		let activity: LiveActivity<Props> | null = null;
		try {
			activity = current.current ?? helmInboxActivity.getInstances()[0] ?? null;
		} catch (error) {
			// No ActivityKit (an old dev client): nothing to show.
			if (__DEV__) console.warn("Live Activity unavailable", error);
			return;
		}
		if (!props) {
			if (activity) void activity.end("immediate");
			current.current = null;
			return;
		}
		if (activity) {
			void activity.update(props);
			current.current = activity;
			return;
		}
		try {
			const started = helmInboxActivity.start(props, props.url);
			current.current = started;
			const send = async (pushToken: string | null) => {
				const installationId = await getInstallationId();
				await actions.setLiveActivityToken({
					installationId,
					activityId: started.getId(),
					pushToken,
				});
			};
			void started
				.getPushToken()
				.then((token) => (token ? send(token) : undefined));
			started.addPushTokenListener((event) => void send(event.pushToken));
		} catch (error) {
			// Live Activities are off for Helm in iOS Settings, or ActivityKit refused.
			if (__DEV__) console.warn("Live Activity did not start", error);
		}
	}, [items, settings, now, locale, actions]);
}
