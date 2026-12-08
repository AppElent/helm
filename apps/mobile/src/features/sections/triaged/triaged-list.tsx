import { fmt } from "@helm/core/i18n";
import type { Item, TriageFields } from "@helm/core/items";
import {
	appChoices,
	appEditable,
	groupEditable,
	groupLabelNames,
	type SourceCatalog,
	type SourceView,
	typeChoices,
} from "@helm/core/sources";
import { TRIAGE_PRIORITIES, TRIAGE_RISKS, TRIAGE_TYPES } from "@helm/core/view";
import { Link } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { useHelmActions, useItems, useSources } from "../../../data/helm-data";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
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
 * Each source connection's catalog, loaded once per connection: Soort and
 * App offer what an edit can put on the issue there (APP-1198). A
 * connection whose catalog has not come in, or failed, is left out.
 */
function useCatalogs(
	sources: SourceView[] | undefined,
): Record<string, SourceCatalog> {
	const actions = useHelmActions();
	const [catalogs, setCatalogs] = useState<Record<string, SourceCatalog>>({});
	const connections = [...new Set((sources ?? []).map((s) => s.connectionId))]
		.sort()
		.join(" ");
	useEffect(() => {
		let live = true;
		for (const id of connections ? connections.split(" ") : [])
			actions
				.sourceOptions(id)
				.then((catalog) => {
					if (live) setCatalogs((all) => ({ ...all, [id]: catalog }));
				})
				// Soort then offers Helm's types and App the row's value; the
				// edit still checks the name.
				.catch(() => {});
		return () => {
			live = false;
		};
	}, [actions, connections]);
	return catalogs;
}

/** Triaged (T1, T2): the Twijfel segment first, edits go straight to the issue. */
export function TriagedList({ items, now }: { items: Item[]; now: number }) {
	const t = useMessages();
	const colors = useColors();
	const [segment, setSegment] = useState<"unsure" | "all">("unsure");
	const unsure = items.filter((item) => item.uncertainty);
	const shown = segment === "unsure" ? unsure : items;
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
					onPress={() => setSegment("unsure")}
				/>
				<Chip
					label={`${t.triaged.all} ${items.length}`}
					selected={segment === "all"}
					onPress={() => setSegment("all")}
				/>
			</View>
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
	/** Each connection's catalog, once loaded. */
	catalogs: Record<string, SourceCatalog>;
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
	// Soort and App offer what the source's connection can put on the issue.
	const catalog = source ? catalogs[source.connectionId] : undefined;
	const typeGroup = source?.fields?.type?.labelGroup;
	const typeLabels =
		catalog && typeGroup ? groupLabelNames(catalog, typeGroup) : undefined;
	const appOptions = !source
		? apps
		: catalog
			? appChoices(catalog, source.fields, item.displayId, item.app)
			: item.app
				? [item.app]
				: [];
	const provider =
		t.providers[issue?.provider as keyof typeof t.providers] ??
		issue?.provider ??
		"";
	// The row keeps its value until the provider took the edit; a failure
	// offers the same edit again.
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
				label={t.triaged.chooseApp}
				onPress={() =>
					Alert.alert(t.triaged.chooseApp, undefined, [
						...appOptions.map((app) => ({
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
						{TRIAGE_RISKS.map((value) => (
							<Link.MenuAction
								key={value}
								title={t.triage.risks[value]}
								isOn={item.triage?.risk === value}
								disabled={riskLocked}
								onPress={() => void edit({ risk: value }, t.triaged.risk)}
							/>
						))}
					</Link.Menu>
					<Link.Menu title={t.triaged.type} icon="tag">
						{typeChoices(TRIAGE_TYPES, item.triage?.type, typeLabels).map(
							(value) => (
								<Link.MenuAction
									key={value}
									title={typeName(t, value) ?? value}
									isOn={item.triage?.type === value}
									disabled={typeLocked}
									onPress={() => void edit({ type: value }, t.triaged.type)}
								/>
							),
						)}
					</Link.Menu>
					<Link.Menu title={t.triaged.app} icon="square.grid.2x2">
						{appOptions.map((value) => (
							<Link.MenuAction
								key={value}
								title={value}
								isOn={item.app === value}
								disabled={appLocked}
								onPress={() => void edit({ app: value }, t.triaged.app)}
							/>
						))}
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
							onPress={() => void WebBrowser.openBrowserAsync(issue.url)}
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
