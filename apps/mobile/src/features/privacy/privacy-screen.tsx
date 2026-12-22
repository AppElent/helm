import { PRIVACY_EMAIL } from "@helm/core/account";
import { fmt } from "@helm/core/i18n";
import { ScrollView, StyleSheet, View } from "react-native";
import { useMessages } from "../../i18n";
import { AppText } from "../../ui/app-text";
import { useColors } from "../../ui/theme";

/**
 * The privacy policy (APP-1953), the same text as the web's `/privacy`:
 * from sign-in (signed out) and from Instellingen, Account.
 */
export function PrivacyScreen() {
	const t = useMessages();
	const colors = useColors();
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<AppText variant="footnote" tone="text3">
				{t.privacy.updated}
			</AppText>
			{t.privacy.sections.map((section) => (
				<View key={section.title} style={styles.section}>
					<AppText variant="headline" accessibilityRole="header">
						{section.title}
					</AppText>
					{section.paragraphs.map((paragraph) => (
						<AppText key={paragraph} tone="text2" selectable>
							{fmt(paragraph, { email: PRIVACY_EMAIL })}
						</AppText>
					))}
				</View>
			))}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, gap: 24, paddingBottom: 48 },
	section: { gap: 8 },
});
