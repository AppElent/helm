import { ActivityIndicator, Pressable, StyleSheet } from "react-native";
import { AppText } from "./app-text";
import { radius, useColors } from "./theme";

export function PrimaryButton({
	label,
	onPress,
	busy = false,
	disabled = false,
}: {
	label: string;
	onPress: () => void;
	busy?: boolean;
	disabled?: boolean;
}) {
	const colors = useColors();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ busy, disabled: disabled || busy }}
			disabled={disabled || busy}
			onPress={onPress}
			style={({ pressed }) => [
				styles.button,
				{
					backgroundColor: colors.accent,
					opacity: pressed || disabled ? 0.7 : 1,
				},
			]}
		>
			{busy ? (
				<ActivityIndicator color={colors.onAccent} />
			) : (
				<AppText variant="headline" style={{ color: colors.onAccent }}>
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
