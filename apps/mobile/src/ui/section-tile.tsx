import { SECTION_SYMBOLS, type SectionKey } from "@helm/core/sections";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { radius, useColors } from "./theme";

/** The section icon tile of a row; accent-tinted when the item blocks work. */
export function SectionTile({
	section,
	accent = false,
	size = 30,
}: {
	section: SectionKey;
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
				name={SECTION_SYMBOLS[section] as never}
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
