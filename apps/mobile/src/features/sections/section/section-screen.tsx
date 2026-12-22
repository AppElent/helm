import {
	activeChips,
	applyFilters,
	facets,
	hasFilters,
	NO_FILTERS,
} from "@helm/core/filters";
import { fmt } from "@helm/core/i18n";
import type { SectionKey } from "@helm/core/sections";
import { SOURCE_SECTIONS, sectionHasSource } from "@helm/core/sources";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useAnswers, useItems, useSources } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { SmallButton } from "../../../ui/small-button";
import { radius, type, useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";
import { ItemRow } from "../../items/row/item-row";
import { FilterSheet } from "../../now/inbox/filter-sheet";
import { itemFacts, useFilters, useQuery } from "../../now/inbox/filter-store";
import { FilteredEmpty } from "../../now/inbox/filtered-empty";
import { ActiveChips } from "../../now/inbox/quick-chips";
import {
	segmentRows,
	TriagedList,
	type TriagedSegment,
} from "../triaged/triaged-list";
import { SectionNoSource } from "./section-no-source";

/**
 * One section: its open items, oldest first, then the answered link. Search
 * and the shared filters narrow it (APP-1976); Soort hides itself, as a
 * section holds one kind.
 */
export function SectionScreen({ section }: { section: SectionKey }) {
	const t = useMessages();
	const colors = useColors();
	const router = useRouter();
	const now = useNow();
	const items = useItems();
	const answered = (useAnswers() ?? []).filter(
		(answer) => answer.item.section === section,
	).length;
	const [filters, setFilters] = useFilters(section);
	const [query, setQuery] = useQuery(section);
	const open = useMemo(
		() =>
			(items ?? [])
				.filter((item) => item.section === section && item.status === "open")
				.sort((a, b) => a.createdAt - b.createdAt),
		[items, section],
	);
	const [segment, setSegment] = useState<TriagedSegment>("unsure");
	const filtered = hasFilters(filters, query);
	const shown = applyFilters(open, itemFacts, filters, query, now);
	// Triaged shows one segment: the sheet and the empty state count that.
	const triaged = section === "triaged";
	const visible = triaged ? segmentRows(shown, segment) : shown;
	const pool = useMemo(
		() => (triaged ? segmentRows(open, segment) : open),
		[triaged, open, segment],
	);
	const hidden = pool.length;
	const options = useMemo(
		() => facets(pool.map(itemFacts), filters, query, now),
		[pool, filters, query, now],
	);

	const clear = () => {
		setQuery("");
		setFilters(NO_FILTERS);
	};
	// W9h: Nieuw and Triaged stay empty until a source fills them (as on web).
	const sources = useSources();
	const sourceSection = SOURCE_SECTIONS.find((key) => key === section);
	const noSource =
		sourceSection !== undefined &&
		sources !== undefined &&
		open.length === 0 &&
		!sectionHasSource(sources, sourceSection);

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<AppText variant="subheadline" tone="text2" style={styles.inset}>
				{filtered
					? `${fmt(t.inboxFilters.of, { shown: visible.length, total: pool.length })} · ${t.inboxFilters.filtered}`
					: t.sectionSubtitles[section]}
			</AppText>
			{open.length > 0 ? (
				<>
					<TextInput
						value={query}
						onChangeText={setQuery}
						placeholder={t.inboxFilters.search}
						placeholderTextColor={colors.text3}
						accessibilityLabel={t.inboxFilters.search}
						clearButtonMode="while-editing"
						returnKeyType="search"
						autoCorrect={false}
						style={[
							styles.search,
							{ backgroundColor: colors.surface2, color: colors.text },
						]}
					/>
					<ActiveChips
						chips={activeChips(filters)}
						filters={filters}
						onChange={setFilters}
					/>
				</>
			) : null}
			{sourceSection && noSource ? (
				<SectionNoSource section={sourceSection} />
			) : triaged ? (
				<TriagedList
					items={shown}
					now={now}
					segment={segment}
					onSegment={setSegment}
					empty={
						filtered && hidden > 0 ? (
							<FilteredEmpty hidden={hidden} onClear={clear} />
						) : undefined
					}
				/>
			) : filtered && open.length > 0 && shown.length === 0 ? (
				<FilteredEmpty hidden={open.length} onClear={clear} />
			) : open.length === 0 ? (
				<AppText tone="text2" style={styles.inset}>
					{fmt(t.sectionList.empty, { section: t.sections[section] })}
				</AppText>
			) : (
				<View
					style={[
						styles.card,
						{ backgroundColor: colors.surface, borderColor: colors.line },
					]}
				>
					{shown.map((item, index) => (
						<View key={item.id}>
							{index > 0 ? (
								<View
									style={[styles.separator, { backgroundColor: colors.line }]}
								/>
							) : null}
							<ItemRow item={item} now={now} />
						</View>
					))}
				</View>
			)}
			{answered > 0 ? (
				<View style={styles.inset}>
					<SmallButton
						label={fmt(t.sectionList.answeredEarlier, { n: answered })}
						onPress={() =>
							router.push({ pathname: "/beantwoord", params: { section } })
						}
					/>
				</View>
			) : null}
			<FilterSheet
				list={section}
				filters={filters}
				facets={options}
				shown={visible.length}
				onChange={setFilters}
			/>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 120, gap: 16 },
	inset: { paddingHorizontal: 4, alignItems: "flex-start" },
	search: {
		minHeight: 36,
		borderRadius: 10,
		paddingHorizontal: 10,
		...type.body,
	},
	card: {
		borderRadius: radius.panel,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	separator: { height: StyleSheet.hairlineWidth, marginLeft: 58 },
});
