import { Text, type TextProps } from "react-native";
import { type, useColors } from "./theme";

type Variant = keyof typeof type;

/** All text on the phone: a system text style in a theme colour. */
export function AppText({
	variant = "body",
	tone = "text",
	mono = false,
	inline = false,
	style,
	...props
}: TextProps & {
	variant?: Variant;
	tone?: "text" | "text2" | "text3" | "accentText" | "danger" | "ok";
	/** IDs and commit SHAs. */
	mono?: boolean;
	/** A span inside other text: it keeps that text's size and weight. */
	inline?: boolean;
}) {
	const colors = useColors();
	return (
		<Text
			{...props}
			style={[
				!inline && type[variant],
				{ color: colors[tone] },
				mono && { fontFamily: "Menlo" },
				style,
			]}
		/>
	);
}
