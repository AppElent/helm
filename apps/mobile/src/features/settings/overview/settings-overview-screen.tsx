import { fmt } from "@helm/core/i18n";
import { useRouter } from "expo-router";
import { Alert, ScrollView, StyleSheet } from "react-native";
import { DEMO_SCENARIO } from "../../../data/demo-mode";
import { useHelmData } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { chooseFeedbackKind } from "../../../observability/report";
import { feedbackAvailable, showFeedback } from "../../../observability/sentry";
import { whenNothingPresented } from "../../../observability/shake-to-report";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";
import { LanguageSetting } from "../language/language-setting";
import { AppVersion } from "./app-version";

/** Instellingen (P6): Meldingen, Verbindingen, Routes, Secties, language, Account, Wat is er nieuw, Report a problem, version. */
export function SettingsOverviewScreen() {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const rules = useHelmData().useRules();

	// The form is a modal of its own and cannot present over Instellingen, so
	// Instellingen closes first and the form opens once it has gone (its
	// layout holds a shake blocker until then).
	// It asks Probleem or Verbetering first (APP-1834).
	const reportProblem = async () => {
		if (!feedbackAvailable()) {
			Alert.alert(t.feedback.unavailable);
			return;
		}
		const kind = await chooseFeedbackKind(t.feedback);
		if (!kind) return;
		whenNothingPresented(() =>
			showFeedback({ kind, entry: "settings", route: "/instellingen" }),
		);
		router.back();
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
					symbol="person.crop.circle.badge.checkmark"
					title={t.delegationMobile.title}
					detail={
						rules &&
						fmt(t.delegationMobile.enabledCount, {
							n: rules.filter((r) => r.enabled).length,
						})
					}
					onPress={() => router.push("/instellingen/namens-jou")}
				/>
				<GroupedRow
					symbol="square.stack"
					title={t.sectionSettings.title}
					onPress={() => router.push("/instellingen/secties")}
				/>
			</GroupedSection>
			<LanguageSetting />
			{/* The demo has no real account to show (APP-1897). */}
			{DEMO_SCENARIO ? null : (
				<GroupedSection>
					<GroupedRow
						symbol="person.crop.circle"
						title={t.settings.account.title}
						onPress={() => router.push("/instellingen/account")}
					/>
				</GroupedSection>
			)}
			<GroupedSection>
				<GroupedRow
					symbol="sparkles"
					title={t.whatsNew.title}
					onPress={() => router.push("/instellingen/wat-is-er-nieuw")}
				/>
			</GroupedSection>
			<GroupedSection footer={t.feedback.hint}>
				<GroupedRow
					symbol="exclamationmark.bubble"
					title={t.feedback.row}
					onPress={() => void reportProblem()}
					chevron={false}
				/>
			</GroupedSection>
			<AppVersion />
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 60, gap: 28 },
});
