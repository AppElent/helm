import { runningRelease } from "@helm/core/whats-new";
import { Stack, useRouter } from "expo-router";
import { ScrollView, StyleSheet } from "react-native";
import { useI18n } from "../../../i18n";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { HeaderButton } from "../../../ui/header-button";
import { useColors } from "../../../ui/theme";
import { ReleaseView, releaseName } from "./release-view";
import { phoneReader, useWhatsNew } from "./use-whats-new";

/** The sheet after an update: the release this phone now runs (APP-1958). */
export function ReleaseSheetScreen() {
	const { messages: t } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const state = useWhatsNew();
	const release =
		state.status === "ready" ? runningRelease(state.feed, phoneReader()) : null;
	const close = () => router.back();

	return (
		<>
			<Stack.Screen
				options={{
					title: t.whatsNew.noticeTitle,
					headerRight: () => (
						<HeaderButton label={t.whatsNew.done} onPress={close} primary />
					),
				}}
			/>
			<ScrollView
				contentInsetAdjustmentBehavior="automatic"
				style={{ backgroundColor: colors.bg }}
				contentContainerStyle={styles.content}
			>
				{release ? (
					<GroupedSection header={releaseName(release, t)}>
						<ReleaseView release={release} />
					</GroupedSection>
				) : null}
				<GroupedSection>
					<GroupedRow
						symbol="list.bullet"
						title={t.whatsNew.allReleases}
						onPress={() => {
							close();
							router.push("/instellingen/wat-is-er-nieuw");
						}}
					/>
				</GroupedSection>
			</ScrollView>
		</>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 28 },
});
