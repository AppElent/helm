import { plural } from "@helm/core/i18n";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";

/** P3: the filters and search hide every item (APP-1943). */
export function FilteredEmpty({
	hidden,
	onClear,
}: {
	hidden: number;
	onClear: () => void;
}) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const f = t.inboxFilters;
	return (
		<View style={styles.empty}>
			<SymbolView
				name="line.3.horizontal.decrease.circle"
				size={44}
				tintColor={colors.text3}
			/>
			<AppText variant="headline" style={styles.center}>
				{f.emptyTitle}
			</AppText>
			<AppText variant="subheadline" tone="text2" style={styles.center}>
				{plural(locale, hidden, f.emptyBody)}
			</AppText>
			<SmallButton label={f.clearFilters} onPress={onClear} />
		</View>
	);
}

const styles = StyleSheet.create({
	empty: {
		alignItems: "center",
		justifyContent: "center",
		padding: 32,
		gap: 8,
		minHeight: 320,
	},
	center: { textAlign: "center" },
});
