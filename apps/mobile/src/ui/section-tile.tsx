import type { ItemKind } from "@helm/core/model";
import { SECTION_SYMBOLS, type SectionKey } from "@helm/core/sections";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { radius, useColors } from "./theme";

/** Kinds whose symbol differs from their section's. */
const KIND_SYMBOLS: Partial<Record<ItemKind, string>> = {
	setup: "slider.horizontal.3",
};

/** The icon tile of a row, by kind, else section; accent-tinted when the item blocks work. */
export function SectionTile({
	section,
	kind,
	accent = false,
	size = 30,
}: {
	section: SectionKey;
	kind?: ItemKind;
	accent?: boolean;
	size?: number;
}) {
	const colors = useColors();
	return (
		<View
			style={[
				styles.tile,
				{
					width: size,
					height: size,
					backgroundColor: accent ? colors.selected : colors.surface2,
					borderColor: accent ? colors.accent : colors.line,
				},
			]}
		>
			<SymbolView
				name={
					((kind && KIND_SYMBOLS[kind]) ?? SECTION_SYMBOLS[section]) as never
				}
				size={size * 0.55}
				tintColor={accent ? colors.accentText : colors.text2}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	tile: {
		borderRadius: radius.control,
		borderWidth: StyleSheet.hairlineWidth,
		alignItems: "center",
		justifyContent: "center",
	},
});
