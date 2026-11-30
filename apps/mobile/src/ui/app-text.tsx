import { Text, type TextProps } from "react-native";
import { type, useColors } from "./theme";

type Variant = keyof typeof type;

/** All text on the phone: a system text style in a theme colour. */
export function AppText({
	variant = "body",
	tone = "text",
	style,
	...props
}: TextProps & {
	variant?: Variant;
	tone?: "text" | "text2" | "text3" | "accentText" | "danger";
}) {
	const colors = useColors();
	return (
		<Text {...props} style={[type[variant], { color: colors[tone] }, style]} />
	);
}
