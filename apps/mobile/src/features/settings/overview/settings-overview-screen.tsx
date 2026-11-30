import { useRouter } from "expo-router";
import { ScrollView, StyleSheet } from "react-native";
import { sampleData } from "../../../data/data-source";
import { useMessages } from "../../../i18n";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";
import { LanguageSetting } from "../language/language-setting";
import { SampleDataSetting } from "./sample-data-setting";

/** Instellingen (P6): Meldingen, Verbindingen, Routes, Secties, language, Account. */
export function SettingsOverviewScreen() {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<GroupedSection>
				<GroupedRow
					symbol="bell.badge"
					title={t.notifications.title}
					onPress={() => router.push("/instellingen/meldingen")}
				/>
				<GroupedRow
					symbol="link"
					title={t.connections.title}
					onPress={() => router.push("/instellingen/verbindingen")}
				/>
				<GroupedRow
					symbol="arrow.triangle.branch"
					title={t.routes.title}
					onPress={() => router.push("/instellingen/routes")}
				/>
				<GroupedRow
					symbol="square.stack"
					title={t.sectionSettings.title}
					onPress={() => router.push("/instellingen/secties")}
				/>
			</GroupedSection>
			<LanguageSetting />
			{sampleData ? (
				<SampleDataSetting store={sampleData} />
			) : (
				<GroupedSection>
					<GroupedRow
						symbol="person.crop.circle"
						title={t.settings.account.title}
						onPress={() => router.push("/instellingen/account")}
					/>
				</GroupedSection>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 28 },
});
