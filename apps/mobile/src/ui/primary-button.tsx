import { ActivityIndicator, Pressable, StyleSheet } from "react-native";
import { AppText } from "./app-text";
import { radius, useColors } from "./theme";

export function PrimaryButton({
	label,
	onPress,
	busy = false,
	disabled = false,
	variant = "primary",
}: {
	label: string;
	onPress: () => void;
	busy?: boolean;
	disabled?: boolean;
	/** `secondary`: the quieter second choice next to a primary button. */
	variant?: "primary" | "secondary";
}) {
	const colors = useColors();
	const secondary = variant === "secondary";
	const labelColor = secondary ? colors.accentText : colors.onAccent;
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ busy, disabled: disabled || busy }}
			disabled={disabled || busy}
			onPress={onPress}
			style={({ pressed }) => [
				styles.button,
				{
					backgroundColor: secondary ? "transparent" : colors.accent,
					opacity: pressed || disabled ? 0.7 : 1,
				},
			]}
		>
			{busy ? (
				<ActivityIndicator color={labelColor} />
			) : (
				<AppText variant="headline" style={{ color: labelColor }}>
					{label}
				</AppText>
			)}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		minHeight: 50,
		borderRadius: radius.card,
		alignItems: "center",
		justifyContent: "center",
		paddingHorizontal: 16,
	},
});
