import { Pressable } from "react-native";
import { AppText } from "./app-text";
import { useColors } from "./theme";

/** A text action in the navigation bar ("Annuleer", "Bewaar", "Klaar"). */
export function HeaderButton({
	label,
	onPress,
	primary = false,
	disabled = false,
}: {
	label: string;
	onPress: () => void;
	/** The confirming action: semibold. */
	primary?: boolean;
	disabled?: boolean;
}) {
	const colors = useColors();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ disabled }}
			disabled={disabled}
			onPress={onPress}
			hitSlop={10}
		>
			<AppText
				style={{
					color: disabled ? colors.text3 : colors.accentText,
					fontWeight: primary ? "600" : "400",
				}}
			>
				{label}
			</AppText>
		</Pressable>
	);
}
