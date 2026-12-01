import { fmt } from "@helm/core/i18n";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";

/** S1: nothing waits. */
export function NowEmpty({ now }: { now: number }) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const time = new Date(now).toLocaleTimeString(locale, {
		hour: "2-digit",
		minute: "2-digit",
	});
	return (
		<View style={styles.empty}>
			<SymbolView name="checkmark.circle" size={44} tintColor={colors.text3} />
			<AppText variant="headline" style={styles.center}>
				{t.now.emptyTitle}
			</AppText>
			<AppText variant="subheadline" tone="text2" style={styles.center}>
				{fmt(t.inbox.updatedAt, { time })}
			</AppText>
			<SmallButton
				label={t.inbox.viewTriaged}
				onPress={() =>
					router.push({
						pathname: "/secties/[section]",
						params: { section: "triaged" },
					})
				}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	empty: {
		alignItems: "center",
		justifyContent: "center",
		padding: 32,
		gap: 8,
		minHeight: 360,
	},
	center: { textAlign: "center" },
});
