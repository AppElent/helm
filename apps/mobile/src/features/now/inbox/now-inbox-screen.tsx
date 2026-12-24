import {
	applyFilters,
	facets,
	hasFilters,
	matchesQuery,
	NO_FILTERS,
} from "@helm/core/filters";
import { fmt } from "@helm/core/i18n";
import type { InboxLane } from "@helm/core/inbox";
import { itemName } from "@helm/core/issue-refs";
import {
	buildNow,
	failedDeliveryBanner,
	nowHeader,
	waitLabel,
	waitTemplate,
} from "@helm/core/phone-inbox";
import { useNetworkState } from "expo-network";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import {
	useAnswers,
	useConnections,
	useItems,
	useSettings,
	useSources,
	useUnreachableProvider,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { SmallButton } from "../../../ui/small-button";
import { radius, type, useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";
import { BehalfSummaryRow } from "../../behalf/summary/behalf-summary-row";
import { ItemRow } from "../../items/row/item-row";
import { restoreLater, useLater } from "../../items/row/later-store";
import { StackRow } from "../../items/row/stack-row";
import { failingSource, failingSourceKey } from "./failing-source";
import { FilterSheet } from "./filter-sheet";
import { itemFacts, useFilters, useQuery } from "./filter-store";
import { FilteredEmpty } from "./filtered-empty";
import { NowEmpty } from "./now-empty";
import { NowSkeleton } from "./now-skeleton";
import { OnboardingCard } from "./onboarding-card";
import { QuickChips } from "./quick-chips";
import { visibleInNow } from "./visible-items";

const dismissed = new Set<string>();
/** Sources hidden with "Verberg" (W9i), for this session. */
const hiddenSources = new Set<string>();

/** Nu (P1): everything waiting on you, oldest first, grouped by wait. */
export function NowInboxScreen({ lane = "now" }: { lane?: InboxLane }) {
	const { messages: t } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const now = useNow();
	const items = useItems();
	const answers = useAnswers();
	const settings = useSettings();
	const later = useLater();
	const provider = useUnreachableProvider();
	const network = useNetworkState();
	const sources = useSources();
	const connections = useConnections()?.connections;
	const [filters, setFilters] = useFilters(lane);
	const [query, setQuery] = useQuery(lane);
	const [, setDismissTick] = useState(0);

	const open = useMemo(
		() =>
			visibleInNow(items ?? [], settings?.hiddenSections ?? [], later, lane),
		[items, settings, later, lane],
	);
	const deferred = visibleInNow(
		items ?? [],
		settings?.hiddenSections ?? [],
		new Set(),
		lane,
	).filter((item) => later.has(item.id));
	const total = nowHeader(open);
	const filtered = hasFilters(filters, query);
	const shown = applyFilters(open, itemFacts, filters, query, now);
	const header = nowHeader(shown);
	// "All" clears the filters but keeps the search, so it counts the search.
	const searched = nowHeader(
		open.filter((item) => matchesQuery(itemFacts(item), query)),
	);
	const options = useMemo(
		() => facets(open.map(itemFacts), filters, query, now),
		[open, filters, query, now],
	);
	const groups = buildNow(shown, now);
	const failed = answers ? failedDeliveryBanner(answers, dismissed) : null;
	const sourceDown = failingSource(sources, connections, hiddenSources);
	const firstRun =
		items !== undefined && items.length === 0 && (answers?.length ?? 0) === 0;

	const oldest = header.oldest ? waitLabel(header.oldest.createdAt, now) : null;
	const age = oldest
		? fmt(waitTemplate(oldest.unit, t.inbox), { n: oldest.value })
		: "";

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{total.count > 0 ? (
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
			) : null}

			{total.count > 0 && filtered && header.count === 0 ? (
				<AppText variant="subheadline" tone="text2" style={styles.inset}>
					<AppText variant="subheadline" style={styles.bold}>
						{fmt(t.inboxFilters.of, { shown: 0, total: total.count })}
					</AppText>
					{` · ${t.inboxFilters.filtered}`}
				</AppText>
			) : null}
			{header.count > 0 ? (
				<AppText variant="subheadline" tone="text2" style={styles.inset}>
					<AppText variant="subheadline" style={styles.bold}>
						{filtered
							? fmt(t.inboxFilters.of, {
									shown: header.count,
									total: total.count,
								})
							: fmt(t.inbox.header, { n: header.count })}
					</AppText>
					{` · ${fmt(t.inbox.oldest, { age })}`}
					{header.blocking > 0 ? (
						<AppText variant="subheadline" tone="accentText">
							{` · ${fmt(t.inbox.blocking, { k: header.blocking })}`}
						</AppText>
					) : null}
					{filtered ? ` · ${t.inboxFilters.filtered}` : null}
				</AppText>
			) : null}

			{network.isConnected === false ? (
				<Banner symbol="wifi.slash" tone="neutral" body={t.inbox.offline} />
			) : null}

			{sourceDown ? (
				<Banner
					symbol="exclamationmark.triangle"
					title={t.sources.banner.title}
					body={fmt(t.sources.banner.body, {
						name: sourceDown.source.name,
						error: fmt(t.sources.errors[sourceDown.error], {
							provider: sourceDown.provider,
						}),
					})}
				>
					<SmallButton
						label={t.sources.banner.hide}
						onPress={() => {
							hiddenSources.add(failingSourceKey(sourceDown.source));
							setDismissTick((tick) => tick + 1);
						}}
					/>
					<SmallButton
						filled
						label={t.sources.banner.view}
						onPress={() =>
							router.push({
								pathname: "/instellingen/verbindingen/[connectionId]",
								params: { connectionId: sourceDown.source.connectionId },
							})
						}
					/>
				</Banner>
			) : provider ? (
				<Banner
					symbol="exclamationmark.triangle"
					title={fmt(t.inbox.providerDown, { provider })}
					body={t.inbox.providerDownBody}
				/>
			) : null}

			{failed ? (
				<Banner
					symbol="exclamationmark.circle"
					tone="danger"
					title={fmt(t.inbox.failedTitle, {
						id: itemName(failed.item, t.issueRefs),
					})}
					body={fmt(t.inbox.failedBody, {
						error:
							failed.deliveries.find((delivery) => delivery.state === "failed")
								?.lastError ?? "",
					})}
				>
					<SmallButton
						label={t.inbox.hide}
						onPress={() => {
							dismissed.add(failed.id);
							setDismissTick((tick) => tick + 1);
						}}
					/>
					<SmallButton
						filled
						label={t.inbox.viewItem}
						onPress={() =>
							router.push({
								pathname: "/beantwoord/[id]",
								params: { id: failed.id },
							})
						}
					/>
				</Banner>
			) : null}

			{/* N1: answers on your behalf; not counted in "wachten op jou". */}
			{lane === "now" ? <BehalfSummaryRow /> : null}

			{total.count > 0 ? (
				<QuickChips
					total={searched.count}
					filters={filters}
					facets={options}
					onChange={setFilters}
				/>
			) : null}

			{deferred.length > 0 ? (
				<SmallButton
					label={fmt(t.inbox.restoreLater, { n: deferred.length })}
					onPress={() => restoreLater(deferred.map((item) => item.id))}
				/>
			) : null}
			{items === undefined ? (
				<NowSkeleton />
			) : firstRun ? (
				<OnboardingCard />
			) : total.count === 0 ? (
				<NowEmpty now={now} actions={lane === "actions"} />
			) : header.count === 0 ? (
				<FilteredEmpty
					hidden={total.count}
					onClear={() => {
						setQuery("");
						setFilters(NO_FILTERS);
					}}
				/>
			) : (
				groups.map((group) => (
					<View key={group.key} style={styles.group}>
						<View style={[styles.groupHeader, styles.inset]}>
							<AppText
								variant="footnote"
								tone="text2"
								accessibilityRole="header"
								style={styles.flex}
							>
								{t.inbox.groups[group.key].toUpperCase()}
							</AppText>
							<AppText variant="footnote" tone="text3">
								{group.count}
							</AppText>
						</View>
						<View
							style={[
								styles.card,
								{ backgroundColor: colors.surface, borderColor: colors.line },
							]}
						>
							{group.rows.map((row, index) => (
								<View key={row.type === "item" ? row.item.id : row.key}>
									{index > 0 ? (
										<View
											style={[
												styles.separator,
												{ backgroundColor: colors.line },
											]}
										/>
									) : null}
									{row.type === "item" ? (
										<ItemRow item={row.item} now={now} />
									) : (
										<StackRow
											section={row.section}
											app={row.app}
											items={row.items}
											now={now}
										/>
									)}
								</View>
							))}
						</View>
					</View>
				))
			)}
			<FilterSheet
				list={lane}
				filters={filters}
				facets={options}
				shown={shown.length}
				onChange={setFilters}
			/>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 120, gap: 16 },
	inset: { paddingHorizontal: 4 },
	bold: { fontWeight: "600" },
	search: {
		minHeight: 36,
		borderRadius: 10,
		paddingHorizontal: 10,
		...type.body,
	},
	group: { gap: 6 },
	groupHeader: { flexDirection: "row", alignItems: "flex-end" },
	flex: { flex: 1 },
	card: {
		borderRadius: radius.panel,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	separator: { height: StyleSheet.hairlineWidth, marginLeft: 58 },
});
