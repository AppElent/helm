import {
	activeFilterCount,
	type Facets,
	type InboxFilters,
	NO_FILTERS,
	toggle,
} from "@helm/core/filters";
import { plural } from "@helm/core/i18n";
import { SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedSection } from "../../../ui/grouped-list";
import { HeaderButton } from "../../../ui/header-button";
import { SegmentedControl } from "../../../ui/segmented-control";
import { radius, useColors } from "../../../ui/theme";
import {
	type FilterList,
	setFilterSheet,
	useFilterSheet,
} from "./filter-store";

/** P2: every filter group in a sheet; changes apply at once (APP-1943). */
export function FilterSheet({
	list,
	filters,
	facets,
	shown,
	onChange,
}: {
	list: FilterList;
	filters: InboxFilters;
	facets: Facets;
	shown: number;
	onChange: (filters: InboxFilters) => void;
}) {
	const { messages: t, locale } = useI18n();
	const f = t.inboxFilters;
	const colors = useColors();
	const open = useFilterSheet(list);
	const close = () => setFilterSheet(list, false);
	const any = "any" as const;
	const counted = (label: string, count: number) => `${label} ${count}`;
	return (
		<Modal
			visible={open}
			animationType="slide"
			presentationStyle="pageSheet"
			onRequestClose={close}
		>
			<View style={[styles.sheet, { backgroundColor: colors.bg }]}>
				<View style={styles.nav}>
					<View style={styles.side}>
						{activeFilterCount(filters) > 0 ? (
							<HeaderButton
								label={f.clearAll}
								onPress={() => onChange(NO_FILTERS)}
							/>
						) : null}
					</View>
					<AppText variant="headline" accessibilityRole="header">
						{f.title}
					</AppText>
					<View style={[styles.side, styles.right]}>
						<HeaderButton label={f.done} primary onPress={close} />
					</View>
				</View>
				<ScrollView contentContainerStyle={styles.content}>
					{facets.sections.length > 1 || filters.sections.length > 0 ? (
						<GroupedSection header={f.groups.sections}>
							{facets.sections.map(({ value, count }) => (
								<CheckRow
									key={value}
									label={t.sections[value]}
									count={count}
									checked={filters.sections.includes(value)}
									onPress={() =>
										onChange({
											...filters,
											sections: toggle(filters.sections, value),
										})
									}
								/>
							))}
						</GroupedSection>
					) : null}
					{facets.splits.blocking ? (
						<Segment label={f.groups.blocking}>
							<SegmentedControl
								wrap
								accessibilityLabel={f.groups.blocking}
								value={filters.blocking ?? any}
								options={[
									{ value: any, label: f.any },
									{
										value: "yes",
										label: counted(f.blocking.yes, facets.blocking.yes),
									},
									{
										value: "no",
										label: counted(f.blocking.no, facets.blocking.no),
									},
								]}
								onChange={(value) =>
									onChange({
										...filters,
										blocking: value === any ? undefined : value,
									})
								}
							/>
						</Segment>
					) : null}
					{facets.splits.time ? (
						<Segment label={f.groups.time} footer={f.timeHint}>
							<SegmentedControl
								wrap
								accessibilityLabel={f.groups.time}
								value={filters.time ?? any}
								options={[
									{ value: any, label: f.any },
									{
										value: "quick",
										label: counted(f.time.quick, facets.time.quick),
									},
									{
										value: "long",
										label: counted(f.time.long, facets.time.long),
									},
								]}
								onChange={(value) =>
									onChange({
										...filters,
										time: value === any ? undefined : value,
									})
								}
							/>
						</Segment>
					) : null}
					<Segment label={f.groups.age}>
						<SegmentedControl
							wrap
							accessibilityLabel={f.groups.age}
							value={filters.age ?? any}
							options={[
								{ value: any, label: f.any },
								{ value: "day", label: counted(f.age.day, facets.age.day) },
								{
									value: "week",
									label: counted(f.age.week, facets.age.week),
								},
							]}
							onChange={(value) =>
								onChange({ ...filters, age: value === any ? undefined : value })
							}
						/>
					</Segment>
					{facets.sources.length > 0 ? (
						<GroupedSection header={f.groups.sources}>
							{facets.sources.map(({ value, count }) => (
								<CheckRow
									key={value}
									label={value}
									count={count}
									checked={filters.sources.includes(value)}
									onPress={() =>
										onChange({
											...filters,
											sources: toggle(filters.sources, value),
										})
									}
								/>
							))}
						</GroupedSection>
					) : null}
					{facets.apps.length > 0 ? (
						<GroupedSection header={f.groups.apps}>
							{facets.apps.map(({ value, count }) => (
								<CheckRow
									key={value}
									label={value}
									count={count}
									checked={filters.apps.includes(value)}
									onPress={() =>
										onChange({ ...filters, apps: toggle(filters.apps, value) })
									}
								/>
							))}
						</GroupedSection>
					) : null}
				</ScrollView>
				<View
					style={[
						styles.footer,
						{ borderTopColor: colors.line, backgroundColor: colors.bg },
					]}
				>
					<Pressable
						accessibilityRole="button"
						onPress={close}
						style={({ pressed }) => [
							styles.show,
							{ backgroundColor: colors.accent, opacity: pressed ? 0.8 : 1 },
						]}
					>
						<AppText variant="headline" style={{ color: colors.onAccent }}>
							{plural(locale, shown, f.show)}
						</AppText>
					</Pressable>
				</View>
			</View>
		</Modal>
	);
}

function Segment({
	label,
	footer,
	children,
}: {
	label: string;
	footer?: string;
	children: ReactNode;
}) {
	return (
		<View style={styles.segment}>
			<AppText
				variant="footnote"
				tone="text2"
				accessibilityRole="header"
				style={styles.inset}
			>
				{label.toUpperCase()}
			</AppText>
			{children}
			{footer ? (
				<AppText variant="footnote" tone="text3" style={styles.inset}>
					{footer}
				</AppText>
			) : null}
		</View>
	);
}

function CheckRow({
	label,
	count,
	checked,
	onPress,
}: {
	label: string;
	count: number;
	checked: boolean;
	onPress: () => void;
}) {
	const colors = useColors();
	return (
		<Pressable
			accessibilityRole="checkbox"
			accessibilityState={{ checked }}
			accessibilityLabel={`${label}, ${count}`}
			onPress={onPress}
			style={({ pressed }) => [
				styles.row,
				pressed && { backgroundColor: colors.surface2 },
			]}
		>
			<View style={styles.check}>
				{checked ? (
					<SymbolView
						name="checkmark"
						size={17}
						tintColor={colors.accentText}
					/>
				) : null}
			</View>
			<AppText
				style={styles.flex}
				tone={count === 0 && !checked ? "text3" : "text"}
				numberOfLines={1}
			>
				{label}
			</AppText>
			<AppText tone="text3">{count}</AppText>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	sheet: { flex: 1 },
	nav: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingHorizontal: 16,
		paddingTop: 16,
		paddingBottom: 8,
	},
	side: { flex: 1 },
	right: { alignItems: "flex-end" },
	content: { padding: 16, gap: 20, paddingBottom: 32 },
	segment: { gap: 6 },
	inset: { paddingHorizontal: 16 },
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: 10,
		minHeight: 44,
		paddingHorizontal: 16,
	},
	check: { width: 20, alignItems: "center" },
	flex: { flex: 1 },
	footer: {
		paddingHorizontal: 16,
		paddingTop: 12,
		paddingBottom: 34,
		borderTopWidth: StyleSheet.hairlineWidth,
	},
	show: {
		minHeight: 50,
		borderRadius: radius.card,
		alignItems: "center",
		justifyContent: "center",
	},
});
