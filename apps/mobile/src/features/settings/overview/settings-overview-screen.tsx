import { useClerk, useUser } from "@clerk/expo";
import { fmt } from "@helm/core/i18n";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { radius, useColors } from "../../../ui/theme";
import { LanguageSetting } from "../language/language-setting";

/** Instellingen: language and account. */
export function SettingsOverviewScreen() {
	const t = useMessages();
	const colors = useColors();
	const { user } = useUser();
	const { signOut } = useClerk();
	const email = user?.primaryEmailAddress?.emailAddress ?? "";

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<LanguageSetting />
			<View style={styles.section}>
				<AppText variant="footnote" tone="text2" style={styles.label}>
					{t.settings.account.title.toUpperCase()}
				</AppText>
				<View
					style={[
						styles.group,
						{ backgroundColor: colors.surface, borderColor: colors.line },
					]}
				>
					<View style={styles.row}>
						<AppText tone="text2" numberOfLines={1}>
							{fmt(t.auth.signedInAs, { email })}
						</AppText>
					</View>
					<Pressable
						accessibilityRole="button"
						onPress={() => signOut()}
						style={[
							styles.row,
							{
								borderTopColor: colors.line,
								borderTopWidth: StyleSheet.hairlineWidth,
							},
						]}
					>
						<AppText tone="danger">{t.auth.signOut}</AppText>
					</Pressable>
				</View>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, gap: 28 },
	section: { gap: 6 },
	label: { paddingHorizontal: 16 },
	group: {
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	row: { minHeight: 44, paddingHorizontal: 16, justifyContent: "center" },
});
