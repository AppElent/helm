import { fmt } from "@helm/core/i18n";
import {
	NOTIFY_KEYS,
	type NotificationSettings,
	type NotifyKey,
	shiftTime,
	wantsPushPermission,
} from "@helm/core/notification-settings";
import * as Notifications from "expo-notifications";
import { useEffect, useState } from "react";
import {
	Alert,
	Linking,
	ScrollView,
	StyleSheet,
	Switch,
	View,
} from "react-native";
import {
	useDevices,
	useHelmActions,
	useSettings,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import { ensurePushPermission } from "../../devices/push/use-device-registration";

/** Meldingen (P6): per-section toggles (all off by default), Live Activity, quiet hours, devices. */
export function NotificationsScreen() {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const settings = useSettings();
	const devices = useDevices() ?? [];
	const actions = useHelmActions();
	const [denied, setDenied] = useState(false);

	useEffect(() => {
		void Notifications.getPermissionsAsync().then((result) =>
			setDenied(result.status === "denied"),
		);
	}, []);

	if (!settings)
		return <View style={{ flex: 1, backgroundColor: colors.bg }} />;

	const save = async (patch: Partial<NotificationSettings>) => {
		const next = { ...settings, ...patch };
		try {
			await actions.saveSettings(patch);
		} catch {
			Alert.alert(t.common.error);
			return;
		}
		if (wantsPushPermission(next) && !wantsPushPermission(settings)) {
			const token = await ensurePushPermission().catch(() => null);
			setDenied(token === null);
		}
	};

	const toggleSection = (key: NotifyKey, on: boolean) => {
		const { [key]: _, ...rest } = settings.sections;
		void save({
			sections: on ? { ...settings.sections, [key]: Date.now() } : rest,
		});
	};
	const date = (at: number) =>
		new Date(at).toLocaleDateString(locale, { day: "numeric", month: "short" });
	const switchColors = { true: colors.accent, false: colors.line2 };
	const quiet = settings.quietHours;

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{denied && wantsPushPermission(settings) ? (
				<Banner symbol="bell.slash" body={t.notifications.permissionDenied}>
					<SmallButton
						label={t.notifications.openSettings}
						onPress={() => void Linking.openSettings()}
					/>
				</Banner>
			) : null}

			<GroupedSection
				header={t.notifications.perSection}
				headerRight={t.notifications.offByDefault}
			>
				{NOTIFY_KEYS.map((key) => {
					const since = settings.sections[key];
					return (
						<GroupedRow
							key={key}
							title={t.notifications.keys[key]}
							subtitle={
								since
									? fmt(t.notifications.onSince, { date: date(since) })
									: undefined
							}
							accessory={
								<Switch
									accessibilityLabel={t.notifications.keys[key]}
									value={since !== undefined}
									trackColor={switchColors}
									onValueChange={(on) => toggleSection(key, on)}
								/>
							}
						/>
					);
				})}
			</GroupedSection>

			<GroupedSection
				header={t.notifications.liveActivity}
				footer={t.notifications.liveActivityHint}
			>
				<GroupedRow
					title={t.notifications.liveActivityRow}
					accessory={
						<Switch
							accessibilityLabel={t.notifications.liveActivityRow}
							value={settings.liveActivity}
							trackColor={switchColors}
							onValueChange={(on) => void save({ liveActivity: on })}
						/>
					}
				/>
			</GroupedSection>

			<GroupedSection
				header={t.notifications.quietHours}
				footer={t.notifications.quietHoursHint}
			>
				<GroupedRow
					title={t.notifications.quietHours}
					accessory={
						<Switch
							accessibilityLabel={t.notifications.quietHours}
							value={quiet.enabled}
							trackColor={switchColors}
							onValueChange={(on) =>
								void save({ quietHours: { ...quiet, enabled: on } })
							}
						/>
					}
				/>
				{quiet.enabled
					? (["from", "to"] as const).map((field) => (
							<GroupedRow
								key={field}
								title={t.notifications[field]}
								accessory={
									<View style={styles.stepper}>
										<SmallButton
											label={t.notifications.earlier}
											onPress={() =>
												void save({
													quietHours: {
														...quiet,
														[field]: shiftTime(quiet[field], -30),
													},
												})
											}
										/>
										<AppText
											mono
											accessibilityLabel={`${t.notifications[field]} ${quiet[field]}`}
										>
											{quiet[field]}
										</AppText>
										<SmallButton
											label={t.notifications.later}
											onPress={() =>
												void save({
													quietHours: {
														...quiet,
														[field]: shiftTime(quiet[field], 30),
													},
												})
											}
										/>
									</View>
								}
							/>
						))
					: null}
			</GroupedSection>

			<GroupedSection header={t.notifications.devices}>
				{devices.map((device) => (
					<GroupedRow
						key={device.installationId}
						symbol="iphone"
						title={
							device.current
								? `${device.name} · ${t.notifications.thisDevice}`
								: device.name
						}
						subtitle={fmt(t.notifications.lastSeen, {
							time: date(device.lastSeenAt),
						})}
						accessory={
							device.current ? undefined : (
								<SmallButton
									label={t.notifications.remove}
									onPress={() =>
										void actions
											.removeDevice(device.installationId)
											.catch(() => Alert.alert(t.common.error))
									}
								/>
							)
						}
					/>
				))}
			</GroupedSection>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 28 },
	stepper: { flexDirection: "row", alignItems: "center", gap: 10 },
});
