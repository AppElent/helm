import {
	listedReleases,
	runningRelease,
	WHATS_NEW_PAGE,
	type WhatsNewFeed,
} from "@helm/core/whats-new";
import * as WebBrowser from "expo-web-browser";
import { ActivityIndicator, ScrollView, StyleSheet } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";
import { ReleaseView, releaseName } from "./release-view";
import { phoneReader, useWhatsNew } from "./use-whats-new";

/** Instellingen → Wat is er nieuw: every release for this phone, newest first (APP-1958). */
export function WhatsNewScreen() {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const state = useWhatsNew();
	const open = (url: string) => void WebBrowser.openBrowserAsync(url);

	const page =
		state.status === "ready" ? state.feed.page[locale] : WHATS_NEW_PAGE[locale];
	const link = (
		<GroupedSection>
			<GroupedRow
				symbol="safari"
				title={t.whatsNew.everything}
				chevron={false}
				onPress={() => open(page)}
			/>
		</GroupedSection>
	);

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{state.status === "loading" ? (
				<ActivityIndicator
					accessibilityLabel={t.whatsNew.loading}
					style={styles.note}
				/>
			) : state.status === "failed" ? (
				<AppText tone="text2" style={styles.note}>
					{t.whatsNew.unavailable}
				</AppText>
			) : (
				<Releases feed={state.feed} />
			)}
			{state.status === "loading" ? null : link}
		</ScrollView>
	);
}

/** The listed releases, or "nothing yet" for an empty feed. */
function Releases({ feed }: { feed: WhatsNewFeed }) {
	const { messages: t } = useI18n();
	const running = runningRelease(feed, phoneReader());
	const releases = listedReleases(feed, phoneReader());
	if (releases.length === 0)
		return (
			<AppText tone="text2" style={styles.note}>
				{t.whatsNew.empty}
			</AppText>
		);
	return releases.map((release) => (
		<GroupedSection
			key={release.id}
			header={releaseName(release, t)}
			headerRight={release === running ? t.whatsNew.currentPhone : undefined}
		>
			<ReleaseView release={release} />
		</GroupedSection>
	));
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 28 },
	note: { paddingHorizontal: 16, paddingTop: 8 },
});
