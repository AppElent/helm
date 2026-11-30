import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "./app-text";
import { useColors } from "./theme";

export type ChipTone = "neutral" | "accent" | "danger" | "ok";

/** A small status or meta chip. Pass `onPress` for a filter chip. */
export function Chip({
	label,
	tone = "neutral",
	mono = false,
	selected = false,
	onPress,
}: {
	label: string;
	tone?: ChipTone;
	mono?: boolean;
	selected?: boolean;
	onPress?: () => void;
}) {
	const colors = useColors();
	const fg =
		tone === "accent"
			? colors.accentText
			: tone === "danger"
				? colors.danger
				: tone === "ok"
					? colors.ok
					: colors.text2;
	const style = [
		styles.chip,
		{
			backgroundColor: selected ? colors.text : colors.surface2,
			borderColor: tone === "neutral" ? colors.line : fg,
		},
	];
	const text = (
		<AppText
			variant="footnote"
			mono={mono}
			style={{ color: selected ? colors.bg : fg }}
			numberOfLines={1}
		>
			{label}
		</AppText>
	);
	if (!onPress) return <View style={style}>{text}</View>;
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityState={{ selected }}
			onPress={onPress}
			style={[style, styles.tappable]}
		>
			{text}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	chip: {
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
		paddingHorizontal: 8,
		paddingVertical: 2,
		alignSelf: "flex-start",
	},
	tappable: { paddingHorizontal: 12, paddingVertical: 6 },
});
