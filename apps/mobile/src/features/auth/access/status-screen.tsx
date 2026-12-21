import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { AppText } from "../../../ui/app-text";
import { useColors } from "../../../ui/theme";

/** A full-screen message: loading, connecting, or no access. */
export function StatusScreen({
	title,
	body,
	busy = false,
	children,
}: {
	title?: string;
	body?: string;
	busy?: boolean;
	children?: ReactNode;
}) {
	const colors = useColors();
	return (
		<View style={[styles.screen, { backgroundColor: colors.bg }]}>
			{busy ? <ActivityIndicator color={colors.text2} /> : null}
			{title ? (
				<AppText
					variant="title"
					accessibilityRole="header"
					style={styles.center}
				>
					{title}
				</AppText>
			) : null}
			{body ? (
				<AppText tone="text2" style={styles.center}>
					{body}
				</AppText>
			) : null}
			{children}
		</View>
	);
}

const styles = StyleSheet.create({
	screen: {
		flex: 1,
		alignItems: "stretch",
		justifyContent: "center",
		padding: 24,
		gap: 12,
	},
	center: { textAlign: "center" },
});
