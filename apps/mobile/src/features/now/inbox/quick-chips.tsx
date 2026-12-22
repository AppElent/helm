import {
	type ActiveChip,
	activeChips,
	activeFilterCount,
	chipLabel,
	type Facets,
	type InboxFilters,
	NO_FILTERS,
	removeChip,
	toggle,
} from "@helm/core/filters";
import { fmt } from "@helm/core/i18n";
import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { useColors } from "../../../ui/theme";

/**
 * P1: the quick chips (Alles · Blokkeert · each kind, now combinable) and,
 * under them, the other active filters with × and "Wis alles" (APP-1943).
 */
export function QuickChips({
	total,
	filters,
	facets,
	onChange,
}: {
	total: number;
	filters: InboxFilters;
	facets: Facets;
	onChange: (filters: InboxFilters) => void;
}) {
	const { messages: t } = useI18n();
	const blocking = filters.blocking === "yes";
	const sections = facets.sections
		.filter(({ value, count }) => count > 0 || filters.sections.includes(value))
		.sort((a, b) => b.count - a.count);
	// Kinds and "blocks work: yes" are quick chips; the rest is removable.
	const rest = activeChips(filters).filter(
		(chip) =>
			chip.group !== "sections" &&
			!(chip.group === "blocking" && chip.value === "yes"),
	);
	return (
		<View style={styles.wrap}>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.row}
			>
				<Chip
					label={`${t.inbox.filters.all} ${total}`}
					selected={activeFilterCount(filters) === 0}
					onPress={() => onChange(NO_FILTERS)}
				/>
				{facets.blocking.yes > 0 || blocking ? (
					<Chip
						label={`${t.inbox.filters.blocking} ${facets.blocking.yes}`}
						selected={blocking}
						onPress={() =>
							onChange({ ...filters, blocking: blocking ? undefined : "yes" })
						}
					/>
				) : null}
				{sections.length > 1 || filters.sections.length > 0
					? sections.map(({ value, count }) => (
							<Chip
								key={value}
								label={`${t.sections[value]} ${count}`}
								selected={filters.sections.includes(value)}
								onPress={() =>
									onChange({
										...filters,
										sections: toggle(filters.sections, value),
									})
								}
							/>
						))
					: null}
			</ScrollView>
			<ActiveChips chips={rest} filters={filters} onChange={onChange} />
		</View>
	);
}

/** Active filters with × and "Wis alles"; nothing when none are on. */
export function ActiveChips({
	chips,
	filters,
	onChange,
}: {
	chips: ActiveChip[];
	filters: InboxFilters;
	onChange: (filters: InboxFilters) => void;
}) {
	const { messages: t } = useI18n();
	const colors = useColors();
	if (chips.length === 0) return null;
	return (
		<View style={styles.active}>
			{chips.map((chip) => {
				const label = chipLabel(chip, t);
				return (
					<View
						key={`${chip.group}:${chip.value}`}
						style={[
							styles.removable,
							{
								backgroundColor: colors.accentSoft,
								borderColor: colors.accent,
							},
						]}
					>
						<AppText variant="subheadline" style={styles.bold}>
							{label}
						</AppText>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={fmt(t.inboxFilters.remove, {
								name: label,
							})}
							hitSlop={8}
							onPress={() => onChange(removeChip(filters, chip))}
						>
							<SymbolView name="xmark" size={12} tintColor={colors.text2} />
						</Pressable>
					</View>
				);
			})}
			<Pressable
				accessibilityRole="button"
				hitSlop={8}
				onPress={() => onChange(NO_FILTERS)}
			>
				<AppText variant="subheadline" tone="accentText" style={styles.bold}>
					{t.inboxFilters.clearAll}
				</AppText>
			</Pressable>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: 10 },
	row: { gap: 8 },
	active: {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 8,
	},
	removable: {
		flexDirection: "row",
		alignItems: "center",
		gap: 8,
		minHeight: 30,
		paddingLeft: 10,
		paddingRight: 10,
		borderRadius: 9,
		borderWidth: StyleSheet.hairlineWidth,
	},
	bold: { fontWeight: "600" },
});
