import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "./app-text";
import { radius, useColors } from "./theme";

/** An iOS segmented control: one of a few options, side by side. */
export function SegmentedControl<T extends string>({
	options,
	value,
	onChange,
	accessibilityLabel,
	wrap = false,
}: {
	options: readonly { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
	accessibilityLabel?: string;
	wrap?: boolean;
}) {
	const colors = useColors();
	return (
		<View
			accessibilityRole="tablist"
			accessibilityLabel={accessibilityLabel}
			style={[styles.track, { backgroundColor: colors.surface2 }]}
		>
			{options.map((option) => {
				const selected = option.value === value;
				return (
					<Pressable
						key={option.value}
						accessibilityRole="tab"
						accessibilityState={{ selected }}
						onPress={() => onChange(option.value)}
						style={[
							styles.segment,
							selected && [
								styles.selected,
								{ backgroundColor: colors.surface, borderColor: colors.line },
							],
						]}
					>
						<AppText
							variant="subheadline"
							numberOfLines={wrap ? undefined : 1}
							style={[selected && styles.bold, wrap && styles.wrapped]}
						>
							{option.label}
						</AppText>
					</Pressable>
				);
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	track: {
		flexDirection: "row",
		borderRadius: radius.control + 1,
		padding: 2,
		gap: 2,
	},
	segment: {
		flex: 1,
		minHeight: 32,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: radius.control - 1,
		paddingHorizontal: 8,
	},
	selected: {
		borderWidth: StyleSheet.hairlineWidth,
		shadowColor: "#000",
		shadowOpacity: 0.08,
		shadowRadius: 3,
		shadowOffset: { width: 0, height: 1 },
	},
	wrapped: { textAlign: "center", paddingVertical: 6 },
	bold: { fontWeight: "600" },
});
