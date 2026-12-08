import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Children, Fragment, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "./app-text";
import { radius, useColors } from "./theme";

/** An iOS inset grouped section: header, rows with hairlines, footer. */
export function GroupedSection({
	header,
	headerRight,
	footer,
	children,
}: {
	header?: string;
	headerRight?: ReactNode;
	footer?: ReactNode;
	children: ReactNode;
}) {
	const colors = useColors();
	const rows = Children.toArray(children).filter(Boolean);
	return (
		<View style={styles.section}>
			{header || headerRight ? (
				<View style={styles.header}>
					{header ? (
						<AppText
							variant="footnote"
							tone="text2"
							accessibilityRole="header"
							style={styles.flex}
						>
							{header.toUpperCase()}
						</AppText>
					) : null}
					{typeof headerRight === "string" ? (
						<AppText variant="footnote" tone="text3">
							{headerRight}
						</AppText>
					) : (
						headerRight
					)}
				</View>
			) : null}
			<View
				style={[
					styles.group,
					{ backgroundColor: colors.surface, borderColor: colors.line },
				]}
			>
				{rows.map((row, index) => (
					<Fragment key={(row as { key?: string }).key ?? index}>
						{index > 0 ? (
							<View
								style={[styles.separator, { backgroundColor: colors.line }]}
							/>
						) : null}
						{row}
					</Fragment>
				))}
			</View>
			{typeof footer === "string" ? (
				<AppText variant="footnote" tone="text2" style={styles.footer}>
					{footer}
				</AppText>
			) : (
				footer
			)}
		</View>
	);
}

/** One row: optional symbol, title, subtitle, and an accessory or chevron. */
export function GroupedRow({
	symbol,
	symbolTint,
	title,
	subtitle,
	detail,
	accessory,
	onPress,
	chevron = Boolean(onPress),
	tone = "text",
	tinted = false,
	accessibilityLabel,
}: {
	symbol?: SymbolViewProps["name"];
	symbolTint?: string;
	/** A string, or a text node for inline styling; a node wraps freely. */
	title: ReactNode;
	subtitle?: ReactNode;
	detail?: string;
	accessory?: ReactNode;
	onPress?: () => void;
	chevron?: boolean;
	tone?: "text" | "danger" | "accentText";
	/** The accent-soft background: something new on this row. */
	tinted?: boolean;
	accessibilityLabel?: string;
}) {
	const colors = useColors();
	const content = (
		<>
			{symbol ? (
				<SymbolView
					name={symbol}
					size={20}
					tintColor={symbolTint ?? colors.accentText}
				/>
			) : null}
			<View style={styles.flex}>
				{typeof title === "string" ? (
					<AppText tone={tone} numberOfLines={2}>
						{title}
					</AppText>
				) : (
					title
				)}
				{typeof subtitle === "string" ? (
					<AppText variant="footnote" tone="text2">
						{subtitle}
					</AppText>
				) : (
					subtitle
				)}
			</View>
			{detail ? (
				<AppText variant="subheadline" tone="text2">
					{detail}
				</AppText>
			) : null}
			{accessory}
			{chevron ? (
				<SymbolView name="chevron.right" size={13} tintColor={colors.text3} />
			) : null}
		</>
	);
	if (!onPress) {
		return (
			<View
				accessibilityLabel={accessibilityLabel}
				style={[styles.row, tinted && { backgroundColor: colors.accentSoft }]}
			>
				{content}
			</View>
		);
	}
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel}
			onPress={onPress}
			style={({ pressed }) => [
				styles.row,
				tinted && { backgroundColor: colors.accentSoft },
				pressed && { backgroundColor: colors.surface2 },
			]}
		>
			{content}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	section: { gap: 6 },
	header: {
		flexDirection: "row",
		alignItems: "flex-end",
		paddingHorizontal: 16,
	},
	flex: { flex: 1, gap: 2 },
	group: {
		borderRadius: radius.panel,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	separator: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
	row: {
		minHeight: 44,
		paddingHorizontal: 16,
		paddingVertical: 10,
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
	},
	footer: { paddingHorizontal: 16 },
});
