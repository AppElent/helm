import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "../../../ui/app-text";
import { radius, useColors } from "../../../ui/theme";

/** How long the toast and its undo stay (5 s, as with answers). */
export const T3_TOAST_MS = 5000;

export type T3StartNotice = {
	id: number;
	title: string;
	body?: string;
	/** A save that failed: the alert symbol in `danger`, no undo. */
	danger?: boolean;
	undo?: { label: string; run: () => void };
};

/**
 * The T3-start toast on Verbindingen (V8c, V8d; designs/connections/
 * t3-start_final.md): "T3-start is nu {naam}" with undo, "Geen T3-start
 * meer" with undo, or a failed save. Goes away after 5 seconds.
 */
export function T3StartToast({
	notice,
	onDone,
}: {
	notice: T3StartNotice;
	onDone: () => void;
}) {
	const colors = useColors();
	const insets = useSafeAreaInsets();
	// biome-ignore lint/correctness/useExhaustiveDependencies: restart per notice
	useEffect(() => {
		// VoiceOver ignores `accessibilityLiveRegion` (Android only).
		AccessibilityInfo.announceForAccessibility(
			[notice.title, notice.body].filter(Boolean).join(" "),
		);
		const timer = setTimeout(onDone, T3_TOAST_MS);
		return () => clearTimeout(timer);
	}, [notice.id]);

	return (
		<View
			pointerEvents="box-none"
			style={[styles.wrap, { bottom: insets.bottom + 12 }]}
		>
			<View
				accessibilityLiveRegion="polite"
				style={[styles.toast, { backgroundColor: colors.text }]}
			>
				{notice.danger ? (
					<SymbolView
						name="exclamationmark.circle"
						size={20}
						tintColor={colors.danger}
					/>
				) : null}
				<View style={styles.body}>
					<AppText variant="subheadline" style={{ color: colors.bg }}>
						{notice.title}
					</AppText>
					{notice.body ? (
						<AppText variant="footnote" style={{ color: colors.text3 }}>
							{notice.body}
						</AppText>
					) : null}
				</View>
				{notice.undo ? (
					<Pressable
						accessibilityRole="button"
						hitSlop={8}
						onPress={() => {
							notice.undo?.run();
							onDone();
						}}
						style={styles.action}
					>
						<AppText variant="headline" style={{ color: colors.accent }}>
							{notice.undo.label}
						</AppText>
					</Pressable>
				) : null}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { position: "absolute", left: 12, right: 12 },
	toast: {
		borderRadius: radius.panel,
		paddingVertical: 10,
		paddingHorizontal: 14,
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		shadowColor: "#000",
		shadowOpacity: 0.2,
		shadowRadius: 12,
		shadowOffset: { width: 0, height: 4 },
	},
	body: { flex: 1, gap: 2 },
	action: { minHeight: 44, justifyContent: "center" },
});
