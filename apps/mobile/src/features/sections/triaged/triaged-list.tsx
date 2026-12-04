import { fmt } from "@helm/core/i18n";
import type { Item, TriageFields } from "@helm/core/items";
import { appEditable } from "@helm/core/sources";
import { TRIAGE_PRIORITIES, TRIAGE_RISKS, TRIAGE_TYPES } from "@helm/core/view";
import { Link } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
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

/** A pulled issue's own type (its Soort label) stays a choice next to the fixed ones. */
function typeChoices(current: string | undefined): string[] {
	const fixed: string[] = [...TRIAGE_TYPES];
	return current && !fixed.includes(current) ? [...fixed, current] : fixed;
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
						<TriagedRow item={item} apps={apps} now={now} />
					</View>
				))}
			</View>
		</View>
	);
}

function TriagedRow({
	item,
	apps,
}: {
	item: Item;
	apps: string[];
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
	const source = useSources()?.find((s) => s.id === sourceId);
	// A source that reads App from the team keeps App read-only (APP-1198).
	const appLocked = source ? !appEditable(source.fields) : false;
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
						...apps.map((app) => ({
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
								onPress={() => void edit({ risk: value }, t.triaged.risk)}
							/>
						))}
					</Link.Menu>
					<Link.Menu title={t.triaged.type} icon="tag">
						{typeChoices(item.triage?.type).map((value) => (
							<Link.MenuAction
								key={value}
								title={typeName(t, value) ?? value}
								isOn={item.triage?.type === value}
								onPress={() => void edit({ type: value }, t.triaged.type)}
							/>
						))}
					</Link.Menu>
					<Link.Menu title={t.triaged.app} icon="square.grid.2x2">
						{(appLocked ? apps.filter((app) => app === item.app) : apps).map(
							(value) => (
								<Link.MenuAction
									key={value}
									title={value}
									isOn={item.app === value}
									disabled={appLocked}
									onPress={() => void edit({ app: value }, t.triaged.app)}
								/>
							),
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
