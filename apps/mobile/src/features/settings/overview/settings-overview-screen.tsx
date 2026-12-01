import * as Sentry from "@sentry/react-native";
import { useRouter } from "expo-router";
import { Alert, ScrollView, StyleSheet } from "react-native";
import { useMessages } from "../../../i18n";
import { feedbackAvailable } from "../../../observability/sentry";
import { DISMISS_SETTLE_MS } from "../../../observability/shake-to-report";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";
import { LanguageSetting } from "../language/language-setting";

/** Instellingen (P6): Meldingen, Verbindingen, Routes, Secties, language, Account, Report a problem. */
export function SettingsOverviewScreen() {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();

	// The form is a modal of its own and cannot present over Instellingen, so
	// Instellingen closes first and the form opens once it has gone.
	const reportProblem = () => {
		if (!feedbackAvailable()) {
			Alert.alert(t.feedback.unavailable);
			return;
		}
		router.back();
		setTimeout(() => {
			try {
				Sentry.showFeedbackForm();
			} catch {
				Alert.alert(t.feedback.unavailable);
			}
		}, DISMISS_SETTLE_MS);
	};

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
			<GroupedSection>
				<GroupedRow
					symbol="person.crop.circle"
					title={t.settings.account.title}
					onPress={() => router.push("/instellingen/account")}
				/>
			</GroupedSection>
			<GroupedSection footer={t.feedback.hint}>
				<GroupedRow
					symbol="exclamationmark.bubble"
					title={t.feedback.report}
					onPress={reportProblem}
					chevron={false}
				/>
			</GroupedSection>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 28 },
});
