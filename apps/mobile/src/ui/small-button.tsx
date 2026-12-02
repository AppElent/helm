import { ActivityIndicator, Pressable, StyleSheet } from "react-native";
import { AppText } from "./app-text";
import { radius, useColors } from "./theme";

/** A row or card button: filled for the recommendation, outlined otherwise. */
export function SmallButton({
	label,
	onPress,
	filled = false,
	busy = false,
	disabled = false,
	grow = false,
	wrap = false,
}: {
	label: string;
	onPress: () => void;
	filled?: boolean;
	busy?: boolean;
	disabled?: boolean;
	grow?: boolean;
	/** Lets a long label wrap onto a second line instead of truncating. */
	wrap?: boolean;
}) {
	const colors = useColors();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ busy, disabled }}
			disabled={disabled || busy}
			onPress={onPress}
			hitSlop={6}
			style={({ pressed }) => [
				styles.button,
				grow && styles.grow,
				wrap && styles.wrap,
				filled
					? { backgroundColor: colors.accent, borderColor: colors.accent }
					: { borderColor: colors.line2, backgroundColor: colors.surface },
				{ opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
			]}
		>
			{busy ? (
				<ActivityIndicator color={filled ? colors.onAccent : colors.text2} />
			) : (
				<AppText
					variant="subheadline"
					numberOfLines={wrap ? 2 : 1}
					style={[
						styles.label,
						wrap && styles.wrapLabel,
						{ color: filled ? colors.onAccent : colors.text },
					]}
				>
					{label}
				</AppText>
			)}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		minHeight: 32,
		paddingHorizontal: 12,
		borderRadius: radius.control,
		borderWidth: StyleSheet.hairlineWidth,
		alignItems: "center",
		justifyContent: "center",
	},
	grow: { flex: 1, minHeight: 44 },
	// In a wrapping flex row the button may narrow to the row's width, so
	// the label wraps; the extra padding keeps two lines clear of the edge.
	wrap: { flexShrink: 1, maxWidth: "100%", paddingVertical: 6 },
	wrapLabel: { textAlign: "center" },
	label: { fontWeight: "600" },
});
