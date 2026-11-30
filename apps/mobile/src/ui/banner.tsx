import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "./app-text";
import { radius, useColors } from "./theme";

/** A callout or banner: bold lead, plain body, optional actions. */
export function Banner({
	symbol,
	tone = "accent",
	title,
	body,
	children,
}: {
	symbol?: SymbolViewProps["name"];
	tone?: "accent" | "danger" | "neutral";
	title?: string;
	body?: string;
	children?: ReactNode;
}) {
	const colors = useColors();
	const edge =
		tone === "danger"
			? colors.danger
			: tone === "accent"
				? colors.accent
				: colors.line2;
	return (
		<View
			accessibilityRole="alert"
			style={[
				styles.banner,
				{
					backgroundColor:
						tone === "neutral" ? colors.surface : colors.selected,
					borderColor: edge,
				},
			]}
		>
			<View style={styles.top}>
				{symbol ? (
					<SymbolView
						name={symbol}
						size={18}
						tintColor={tone === "danger" ? colors.danger : colors.accentText}
					/>
				) : null}
				<AppText variant="subheadline" style={styles.text}>
					{title ? (
						<AppText
							variant="subheadline"
							style={styles.bold}
						>{`${title} `}</AppText>
					) : null}
					{body}
				</AppText>
			</View>
			{children ? <View style={styles.actions}>{children}</View> : null}
		</View>
	);
}

const styles = StyleSheet.create({
	banner: { borderRadius: radius.card, borderWidth: 1, padding: 12, gap: 10 },
	top: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
	text: { flex: 1 },
	bold: { fontWeight: "600" },
	actions: { flexDirection: "row", gap: 8, justifyContent: "flex-end" },
});
