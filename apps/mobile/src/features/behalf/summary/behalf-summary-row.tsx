import { fmt } from "@helm/core/i18n";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";
import { useBehalf } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { radius, useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";
import {
	answererName,
	behalfSummary,
	timeText,
	whatLabel,
} from "../behalf-text";

/**
 * N1, the quiet row at the top of Nu: "{n} namens jou beantwoord" while
 * anything can still be reversed by this device's clock. It reads its own
 * list, so it never changes the waiting count, the badge or the Live
 * Activity. Opens "Namens jou" in Beantwoord (N2).
 */
export function BehalfSummaryRow() {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	// Re-evaluated every 30 s: an answer leaves the count when its 24 hours end.
	const now = useNow(30_000);
	const entries = useBehalf();
	const { count, latest } = behalfSummary(entries ?? [], now);
	if (!latest) return null;
	const title = fmt(t.behalf.row, { n: count });
	const subtitle = fmt(t.behalf.last, {
		what: whatLabel(latest.answer, t),
		agent: answererName(latest.answer, t),
		time: timeText(latest.answer.at, locale),
	});
	return (
		<Pressable
			testID="behalf-row"
			accessibilityRole="button"
			accessibilityLabel={`${title}. ${subtitle}`}
			onPress={() =>
				router.push({ pathname: "/beantwoord", params: { filter: "behalf" } })
			}
			style={({ pressed }) => [
				styles.row,
				{
					backgroundColor: pressed ? colors.surface2 : colors.surface,
					borderColor: colors.line2,
				},
			]}
		>
			<View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
				<SymbolView
					name="person.crop.circle.badge.checkmark"
					size={18}
					tintColor={colors.accentText}
				/>
			</View>
			<View style={styles.body}>
				<AppText variant="subheadline" style={styles.bold}>
					{title}
				</AppText>
				<AppText variant="footnote" tone="text2">
					{subtitle}
				</AppText>
			</View>
			<SymbolView name="chevron.right" size={13} tintColor={colors.text3} />
		</Pressable>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		padding: 12,
		borderRadius: radius.panel,
		borderWidth: 1,
		borderStyle: "dashed",
	},
	icon: {
		width: 30,
		height: 30,
		borderRadius: radius.control,
		alignItems: "center",
		justifyContent: "center",
	},
	body: { flex: 1, gap: 2 },
	bold: { fontWeight: "600" },
});
