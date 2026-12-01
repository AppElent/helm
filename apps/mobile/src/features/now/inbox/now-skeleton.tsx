import { StyleSheet, View } from "react-native";
import { useMessages } from "../../../i18n";
import { radius, useColors } from "../../../ui/theme";

/** S2: rows in the shape of the real ones while Nu loads. */
export function NowSkeleton() {
	const t = useMessages();
	const colors = useColors();
	const block = { backgroundColor: colors.surface2 };
	return (
		<View
			accessibilityLabel={t.common.loading}
			accessibilityRole="progressbar"
			style={[
				styles.card,
				{ backgroundColor: colors.surface, borderColor: colors.line },
			]}
		>
			{[0, 1, 2, 3].map((row) => (
				<View key={row} style={styles.row}>
					<View style={[styles.tile, block]} />
					<View style={styles.lines}>
						<View style={[styles.line, block, { width: "70%" }]} />
						<View style={[styles.line, block, { width: "90%" }]} />
						<View style={[styles.line, block, { width: "40%" }]} />
					</View>
				</View>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		borderRadius: radius.panel,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	row: { flexDirection: "row", gap: 12, padding: 16 },
	tile: { width: 30, height: 30, borderRadius: radius.control },
	lines: { flex: 1, gap: 6 },
	line: { height: 10, borderRadius: 5 },
});
