import { fmt } from "@helm/core/i18n";
import type { Item, TriageFields } from "@helm/core/items";
import {
	appEditable,
	groupEditable,
	type PickerChoices,
	type PickerField,
	pulledChoices,
	type SourceCatalog,
	type SourceView,
	typeChoices,
} from "@helm/core/sources";
import { TRIAGE_PRIORITIES, TRIAGE_RISKS, TRIAGE_TYPES } from "@helm/core/view";
import { Link } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import {
	useCatalogCache,
	useHelmActions,
	useItems,
	useSources,
} from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { deviceOpeners } from "../../../ui/device-openers";
import { openLink } from "../../../ui/open-link";
import { SmallButton } from "../../../ui/small-button";
import { radius, useColors } from "../../../ui/theme";
import { useAnswerQueue } from "../../answer/queue/answer-queue";
import {
	priorityName,
	riskName,
	typeName,
	unsureChip,
} from "../../items/row/triage-meta";

/**
 * Each source connection's catalog: App, Soort and Risico offer what an edit
 * can put on the issue there (APP-1198, APP-1327). Read through the session's
 * catalog cache, so a remount or section switch reuses it within the TTL
 * (APP-1328). A connection missing here is still loading.
 */
function useCatalogs(
	sources: SourceView[] | undefined,
): Record<string, SourceCatalog | "failed"> {
	const actions = useHelmActions();
	const cache = useCatalogCache();
	const connections = [...new Set((sources ?? []).map((s) => s.connectionId))]
		.sort()
		.join(" ");
	const [catalogs, setCatalogs] = useState<
		Record<string, SourceCatalog | "failed">
	>(() => {
		// What the cache already holds, so a repeat visit starts filled.
		const held: Record<string, SourceCatalog> = {};
		for (const id of connections ? connections.split(" ") : []) {
			const catalog = cache.peek(id);
			if (catalog) held[id] = catalog;
		}
		return held;
	});
	useEffect(() => {
		let live = true;
		for (const id of connections ? connections.split(" ") : [])
			cache
				.read(id, () => actions.sourceOptions(id))
				.then((catalog) => {
					if (live)
						setCatalogs((all) =>
							all[id] === catalog ? all : { ...all, [id]: catalog },
						);
				})
				// The pickers then say the choices are not available.
				.catch(() => {
					if (live)
						setCatalogs((all) =>
							all[id] && all[id] !== "failed"
								? all
								: { ...all, [id]: "failed" },
						);
				});
		return () => {
			live = false;
		};
	}, [actions, cache, connections]);
	return catalogs;
}

export type TriagedSegment = "unsure" | "all";

/** The rows a Triaged segment shows. */
export function segmentRows(items: Item[], segment: TriagedSegment): Item[] {
	return segment === "unsure"
		? items.filter((item) => item.uncertainty)
		: items;
}

/**
 * Triaged (T1, T2): the Twijfel segment first, edits go straight to the
 * issue. The section page owns the segment, so it survives a search that
 * matches nothing (APP-1976); `empty` replaces the rows when the filters
 * hide every row of the segment.
 */
export function TriagedList({
	items,
	now,
	segment,
	onSegment,
	empty,
}: {
	items: Item[];
	now: number;
	segment: TriagedSegment;
	onSegment: (segment: TriagedSegment) => void;
	empty?: ReactNode;
}) {
	const t = useMessages();
	const colors = useColors();
	const unsure = segmentRows(items, "unsure");
	const shown = segmentRows(items, segment);
	const apps = [
		...new Set(
			(useItems() ?? [])
				.map((item) => item.app)
				.filter((app): app is string => Boolean(app)),
		),
	].sort();
	const sources = useSources();
	const catalogs = useCatalogs(sources);

	return (
		<View style={styles.wrap}>
			<View style={styles.segment}>
				<Chip
					label={`${t.triaged.unsure} ${unsure.length}`}
					selected={segment === "unsure"}
					onPress={() => onSegment("unsure")}
				/>
				<Chip
					label={`${t.triaged.all} ${items.length}`}
					selected={segment === "all"}
					onPress={() => onSegment("all")}
				/>
			</View>
			{shown.length === 0 && empty ? (
				empty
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
							<TriagedRow
								item={item}
								apps={apps}
								sources={sources}
								catalogs={catalogs}
								now={now}
							/>
						</View>
					))}
				</View>
			)}
		</View>
	);
}

function TriagedRow({
	item,
	apps,
	sources,
	catalogs,
}: {
	item: Item;
	/** The Apps Helm shows: a row without a source (the demo) offers these. */
	apps: string[];
	sources: SourceView[] | undefined;
	/** Each connection's catalog, once loaded or failed. */
	catalogs: Record<string, SourceCatalog | "failed">;
	now: number;
}) {
	const t = useMessages();
	const colors = useColors();
	const actions = useHelmActions();
	const queue = useAnswerQueue();
	const pending = queue.pendingFor(item.id);
	const issue = item.refs.find((ref) => ref.kind === "issue");
	const href = { pathname: "/item/[id]", params: { id: item.id } } as const;
	const looksRight = item.options.findIndex(
		(option) => option.label === t.triaged.looksRight,
	);
	const goAhead = item.options.findIndex(
		(option) => option.label === t.triaged.goAhead,
	);

	const chip = unsureChip(t, item.uncertainty);
	const sourceId =
		item.origin.type === "pull" ? item.origin.sourceId : undefined;
	const source = sources?.find((s) => s.id === sourceId);
	// A source that reads App from the team keeps App read-only (APP-1198).
	const appLocked = source ? !appEditable(source.fields) : false;
	// Soort and Risico change only through the source's label group.
	const typeLocked = source ? !groupEditable(source.fields, "type") : false;
	const riskLocked = source ? !groupEditable(source.fields, "risk") : false;
	// App, Soort and Risico offer only what the source's connection can put
	// on the issue (APP-1327); the demo offers Helm's own values.
	const current = {
		app: item.app,
		type: item.triage?.type,
		risk: item.triage?.risk,
	};
	const choices: Record<PickerField, PickerChoices> = source
		? pulledChoices(
				catalogs[source.connectionId] ?? "loading",
				source.fields,
				item.displayId,
				current,
			)
		: {
				app: { status: "ready", values: apps, selected: current.app },
				type: {
					status: "ready",
					values: typeChoices(TRIAGE_TYPES, current.type),
					selected: current.type,
				},
				risk: {
					status: "ready",
					values: [...TRIAGE_RISKS],
					selected: current.risk,
				},
			};
	const values = (field: PickerField) => {
		const picker = choices[field];
		return picker.status === "ready" ? picker.values : [];
	};
	// Why a picker has no choices yet: a disabled entry says so.
	const waiting = (field: PickerField) => {
		const status = choices[field].status;
		return status === "loading"
			? t.triaged.choicesLoading
			: status === "unavailable"
				? t.triaged.choicesUnavailable
				: undefined;
	};
	const provider =
		t.providers[issue?.provider as keyof typeof t.providers] ??
		issue?.provider ??
		"";
	// The row keeps its value until the provider took the edit; a failure
	// offers the same edit again. Choosing the row's own value changes nothing.
	const choose = (field: PickerField, value: string, name: string) => {
		if (value !== choices[field].selected) void edit({ [field]: value }, name);
	};
	const edit = (
		fields: TriageFields & { app?: string },
		field: string,
	): Promise<void> =>
		actions.updateTriage(item.id, fields).catch(() =>
			Alert.alert(fmt(t.triaged.editFailed, { field, provider }), undefined, [
				{ text: t.answer.noteCancel, style: "cancel" },
				{ text: t.answer.retry, onPress: () => void edit(fields, field) },
			]),
		);
	const answer = (index: number, note?: string) =>
		void queue.submit(item, index, note);

	const primary =
		!item.app && !appLocked ? (
			<SmallButton
				label={waiting("app") ?? t.triaged.chooseApp}
				// No choices (yet): an alert with only Cancel says nothing.
				disabled={values("app").length === 0}
				onPress={() =>
					Alert.alert(t.triaged.chooseApp, undefined, [
						...values("app").map((app) => ({
							text: app,
							onPress: () => void edit({ app }, t.triaged.app),
						})),
						{ text: t.answer.noteCancel, style: "cancel" as const },
					])
				}
			/>
		) : (item.uncertainty || goAhead < 0) && looksRight >= 0 ? (
			<SmallButton
				filled
				label={t.triaged.looksRight}
				disabled={Boolean(pending)}
				onPress={() => answer(looksRight)}
			/>
		) : goAhead >= 0 ? (
			<SmallButton
				filled
				label={t.triaged.goAhead}
				disabled={Boolean(pending)}
				onPress={() => answer(goAhead)}
			/>
		) : null; // No option with that text (another language): the row opens the item.

	return (
		<View style={[styles.row, { backgroundColor: colors.surface }]}>
			<Link href={href} asChild>
				<Link.Trigger>
					<Pressable
						style={StyleSheet.flatten([styles.press, pending && styles.dimmed])}
					>
						<View style={styles.body}>
							<AppText variant="headline" numberOfLines={1}>
								{item.title}
							</AppText>
							<View style={styles.meta}>
								<AppText variant="footnote" mono tone="text3">
									{item.displayId}
								</AppText>
								{chip ? <Chip label={chip} tone="accent" /> : null}
								{[
									item.app,
									priorityName(t, item.triage?.priority),
									riskName(t, item.triage?.risk),
									typeName(t, item.triage?.type),
								]
									.filter(Boolean)
									.map((value) => (
										<AppText key={value} variant="footnote" tone="text2">
											{value}
										</AppText>
									))}
							</View>
						</View>
					</Pressable>
				</Link.Trigger>
				<Link.Menu>
					<Link.Menu title={t.triaged.priority} icon="flag">
						{TRIAGE_PRIORITIES.map((value) => (
							<Link.MenuAction
								key={value}
								title={t.triage.priorities[value]}
								isOn={item.triage?.priority === value}
								onPress={() =>
									void edit({ priority: value }, t.triaged.priority)
								}
							/>
						))}
					</Link.Menu>
					<Link.Menu title={t.triaged.risk} icon="exclamationmark.shield">
						{waiting("risk") ? (
							<Link.MenuAction title={waiting("risk") ?? ""} disabled />
						) : (
							values("risk").map((value) => (
								<Link.MenuAction
									key={value}
									title={riskName(t, value) ?? value}
									isOn={choices.risk.selected === value}
									disabled={riskLocked}
									onPress={() => choose("risk", value, t.triaged.risk)}
								/>
							))
						)}
					</Link.Menu>
					<Link.Menu title={t.triaged.type} icon="tag">
						{waiting("type") ? (
							<Link.MenuAction title={waiting("type") ?? ""} disabled />
						) : (
							values("type").map((value) => (
								<Link.MenuAction
									key={value}
									title={typeName(t, value) ?? value}
									isOn={choices.type.selected === value}
									disabled={typeLocked}
									onPress={() => choose("type", value, t.triaged.type)}
								/>
							))
						)}
					</Link.Menu>
					<Link.Menu title={t.triaged.app} icon="square.grid.2x2">
						{waiting("app") ? (
							<Link.MenuAction title={waiting("app") ?? ""} disabled />
						) : (
							values("app").map((value) => (
								<Link.MenuAction
									key={value}
									title={value}
									isOn={choices.app.selected === value}
									disabled={appLocked}
									onPress={() => choose("app", value, t.triaged.app)}
								/>
							))
						)}
					</Link.Menu>
					{goAhead >= 0 ? (
						<Link.MenuAction
							title={t.triaged.goAheadWithoutMe}
							icon="forward"
							onPress={() => answer(goAhead, t.triaged.goAheadWithoutMe)}
						/>
					) : null}
					{issue ? (
						<Link.MenuAction
							title={t.inbox.openIssue}
							icon="arrow.up.right.square"
							onPress={() => openLink(issue.url, deviceOpeners)}
						/>
					) : null}
				</Link.Menu>
			</Link>
			{primary}
		</View>
	);
}

const styles = StyleSheet.create({
	press: { flex: 1 },
	dimmed: { opacity: 0.5 },
	wrap: { gap: 12 },
	segment: { flexDirection: "row", gap: 8 },
	card: {
		borderRadius: radius.panel,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	separator: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	body: { flex: 1, gap: 4 },
	meta: {
		flexDirection: "row",
		alignItems: "center",
		flexWrap: "wrap",
		gap: 8,
	},
});
