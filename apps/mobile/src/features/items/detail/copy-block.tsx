import * as Clipboard from "expo-clipboard";
import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";
import { radius, useColors } from "../../../ui/theme";

/**
 * A long or multi-line value as one block, full width, with its own Copy
 * button that copies it whole (APP-1941, APP-1995). A long line scrolls
 * sideways instead of wrapping, so it never reads as separate lines.
 */
export function CopyBlock({
	value,
	copied,
	onCopy,
}: {
	value: string;
	copied: boolean;
	onCopy: () => void;
}) {
	const { messages: t } = useI18n();
	const colors = useColors();
	return (
		<View
			testID="copy-block"
			style={[
				styles.block,
				{ backgroundColor: colors.surface2, borderColor: colors.line },
			]}
		>
			<ScrollView horizontal style={styles.flex}>
				<AppText variant="footnote" mono selectable>
					{value}
				</AppText>
			</ScrollView>
			<SmallButton
				label={copied ? t.item.copied : t.item.copy}
				onPress={onCopy}
			/>
		</View>
	);
}

/** A `CopyBlock` that keeps its own "Gekopieerd" for two seconds. */
export function CopyValue({ value }: { value: string }) {
	const [copied, setCopied] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const copy = async () => {
		await Clipboard.setStringAsync(value);
		setCopied(true);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setCopied(false), 2000);
	};
	return <CopyBlock value={value} copied={copied} onCopy={() => void copy()} />;
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	block: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		paddingLeft: 12,
		paddingRight: 6,
		paddingVertical: 6,
	},
});
