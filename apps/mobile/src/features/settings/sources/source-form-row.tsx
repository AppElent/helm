import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "../../../ui/app-text";
import { useColors } from "../../../ui/theme";

/**
 * A form row (V5): the field's label, its value on the right in one line,
 * and a chevron when it opens a picker. A value that no longer exists in the
 * provider shows in danger, with the reason below.
 */
export function SourceFormRow({
	label,
	value,
	problem,
	onPress,
}: {
	label: string;
	value: string;
	problem?: string;
	onPress?: () => void;
}) {
	const colors = useColors();
	const content = (
		<>
			<View style={styles.line}>
				<AppText style={styles.label}>{label}</AppText>
				<AppText
					numberOfLines={1}
					tone={problem ? "danger" : "text2"}
					style={styles.value}
				>
					{value}
				</AppText>
				{onPress ? (
					<SymbolView name="chevron.right" size={13} tintColor={colors.text3} />
				) : null}
			</View>
			{problem ? (
				<AppText variant="footnote" tone="danger">
					{problem}
				</AppText>
			) : null}
		</>
	);
	if (!onPress) return <View style={styles.row}>{content}</View>;
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`${label}, ${value}`}
			onPress={onPress}
			style={({ pressed }) => [
				styles.row,
				pressed && { backgroundColor: colors.surface2 },
			]}
		>
			{content}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	row: {
		minHeight: 44,
		paddingHorizontal: 16,
		paddingVertical: 10,
		justifyContent: "center",
		gap: 4,
	},
	line: { flexDirection: "row", alignItems: "center", gap: 12 },
	label: { flexShrink: 0 },
	value: { flex: 1, textAlign: "right" },
});
