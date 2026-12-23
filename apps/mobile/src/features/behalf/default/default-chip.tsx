import { msLeft } from "@helm/core/behalf";
import { fmt } from "@helm/core/i18n";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { useColors } from "../../../ui/theme";
import { span } from "../behalf-text";

/** N1: "auto {time left}" with a timer on a row whose default answer runs. */
export function DefaultChip({ at, now }: { at: number; now: number }) {
	const { messages: t } = useI18n();
	const colors = useColors();
	const label = fmt(t.behalf.auto, { time: span(msLeft(at, now), t) });
	return (
		<View
			testID="default-chip"
			style={[
				styles.chip,
				{ backgroundColor: colors.surface2, borderColor: colors.line },
			]}
		>
			<SymbolView name="timer" size={11} tintColor={colors.text2} />
			<AppText variant="footnote" tone="text2" numberOfLines={1}>
				{label}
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
	},
});
