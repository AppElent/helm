import { fmt } from "@helm/core/i18n";
import type { InboxLane } from "@helm/core/inbox";
import {
	applyFilter,
	buildNow,
	failedDeliveryBanner,
	filterChips,
	type NowFilter,
	nowHeader,
	waitLabel,
} from "@helm/core/phone-inbox";
import { useNetworkState } from "expo-network";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
	useAnswers,
	useConnections,
	useItems,
	useSettings,
	useSources,
	useUnreachableProvider,
} from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { Chip } from "../../../ui/chip";
import { SmallButton } from "../../../ui/small-button";
import { radius, useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";
import { ItemRow } from "../../items/row/item-row";
import { restoreLater, useLater } from "../../items/row/later-store";
import { StackRow } from "../../items/row/stack-row";
import { failingSource, failingSourceKey } from "./failing-source";
import { NowEmpty } from "./now-empty";
import { NowSkeleton } from "./now-skeleton";
import { OnboardingCard } from "./onboarding-card";
import { visibleInNow } from "./visible-items";

const dismissed = new Set<string>();
/** Sources hidden with "Verberg" (W9i), for this session. */
const hiddenSources = new Set<string>();

/** Nu (P1): everything waiting on you, oldest first, grouped by wait. */
export function NowInboxScreen({ lane = "now" }: { lane?: InboxLane }) {
	const t = useMessages();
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
	const [chosen, setFilter] = useState<NowFilter>({ type: "all" });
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
	const header = nowHeader(open);
	const chips = filterChips(open);
	// Answering the last item of the chosen chip removes the chip: fall back to Alles.
	const filter = chips.some(
		(chip) => JSON.stringify(chip.filter) === JSON.stringify(chosen),
	)
		? chosen
		: ({ type: "all" } as const);
	const groups = buildNow(applyFilter(open, filter), now);
	const failed = answers ? failedDeliveryBanner(answers, dismissed) : null;
	const sourceDown = failingSource(sources, connections, hiddenSources);
	const firstRun =
		items !== undefined && items.length === 0 && (answers?.length ?? 0) === 0;

	const oldest = header.oldest ? waitLabel(header.oldest.createdAt, now) : null;
	const age = oldest
		? fmt(oldest.unit === "h" ? t.inbox.waitHours : t.inbox.waitDays, {
				n: oldest.value,
			})
		: "";

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{header.count > 0 ? (
				<AppText variant="subheadline" tone="text2" style={styles.inset}>
					<AppText variant="subheadline" style={styles.bold}>
						{fmt(t.inbox.header, { n: header.count })}
					</AppText>
					{` · ${fmt(t.inbox.oldest, { age })}`}
					{header.blocking > 0 ? (
						<AppText variant="subheadline" tone="accentText">
							{` · ${fmt(t.inbox.blocking, { k: header.blocking })}`}
						</AppText>
					) : null}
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
					title={fmt(t.inbox.failedTitle, { id: failed.item.displayId })}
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

			{header.count > 0 ? (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.chips}
				>
					{chips.map((chip) => {
						const label =
							chip.filter.type === "all"
								? t.inbox.filters.all
								: chip.filter.type === "blocking"
									? t.inbox.filters.blocking
									: t.sections[chip.filter.section];
						return (
							<Chip
								key={label}
								label={`${label} ${chip.count}`}
								selected={
									JSON.stringify(chip.filter) === JSON.stringify(filter)
								}
								onPress={() => setFilter(chip.filter)}
							/>
						);
					})}
				</ScrollView>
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
			) : header.count === 0 ? (
				<NowEmpty now={now} actions={lane === "actions"} />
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
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 120, gap: 16 },
	inset: { paddingHorizontal: 4 },
	bold: { fontWeight: "600" },
	chips: { gap: 8 },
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
