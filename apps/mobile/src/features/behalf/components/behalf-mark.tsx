import type { Answer } from "@helm/core/items";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { useColors } from "../../../ui/theme";
import { markText } from "../behalf-text";

/**
 * The mark of an answer on the user's behalf: a symbol plus words, never
 * colour alone. `short` shows only "namens jou" (the header chips).
 */
export function BehalfMark({
	answer,
	short = false,
}: {
	answer: Pick<Answer, "via" | "delegate" | "at" | "item">;
	short?: boolean;
}) {
	const { messages: t } = useI18n();
	const colors = useColors();
	const label = short ? t.delegationMobile.mark : markText(answer, t);
	return (
		<View
			testID="behalf-mark"
			style={[
				styles.chip,
				{ backgroundColor: colors.surface2, borderColor: colors.line },
			]}
		>
			<SymbolView
				name={
					answer.via === "default"
						? "timer"
						: "person.crop.circle.badge.checkmark"
				}
				size={11}
				tintColor={colors.text2}
			/>
			<AppText variant="footnote" tone="text2" style={styles.text}>
				{label}
			</AppText>
		</View>
	);
}

/** "teruggedraaid", with the undo symbol. */
export function ReversedChip() {
	const { messages: t } = useI18n();
	const colors = useColors();
	return (
		<View
			style={[
				styles.chip,
				{ backgroundColor: colors.surface2, borderColor: colors.danger },
			]}
		>
			<SymbolView
				name="arrow.uturn.backward"
				size={11}
				tintColor={colors.danger}
			/>
			<AppText variant="footnote" tone="danger" style={styles.text}>
				{t.behalf.reversedChip}
			</AppText>
		</View>
	);
}

const styles = StyleSheet.create({
	chip: {
		flexDirection: "row",
		alignItems: "center",
		gap: 3,
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
		paddingHorizontal: 8,
		paddingVertical: 2,
		alignSelf: "flex-start",
		maxWidth: "100%",
	},
	// Wraps at large Dynamic Type sizes instead of truncating.
	text: { flexShrink: 1 },
});
