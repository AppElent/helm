import { SymbolView } from "expo-symbols";
import { ScrollView, StyleSheet, View } from "react-native";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { useColors } from "../../../ui/theme";

/** Nu: the inbox of decisions. Empty until deliveries exist (APP-1048). */
export function NowInboxScreen() {
	const t = useMessages();
	const colors = useColors();
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<View style={styles.empty}>
				<SymbolView
					name="checkmark.circle"
					size={44}
					tintColor={colors.text3}
				/>
				<AppText variant="headline" style={styles.center}>
					{t.now.emptyTitle}
				</AppText>
				<AppText variant="subheadline" tone="text2" style={styles.center}>
					{t.now.emptyBody}
				</AppText>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { flexGrow: 1 },
	empty: {
		flex: 1,
		alignItems: "center",
		justifyContent: "center",
		padding: 32,
		gap: 8,
		minHeight: 400,
	},
	center: { textAlign: "center" },
});
