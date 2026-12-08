import { fmt } from "@helm/core/i18n";
import {
	SETUP_COLLAPSED_ROWS,
	type SetupActionChip,
	type SetupMark,
	type SetupProposal,
	type SetupRow,
	setupActionLabel,
	setupCounts,
	setupGroupCount,
	setupRowSentence,
	setupRows,
} from "@helm/core/setup";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { radius, useColors } from "../../../ui/theme";

const MARK_SYMBOLS: Record<SetupMark, SymbolViewProps["name"]> = {
	added: "plus",
	changed: "pencil",
	disabled: "power",
};

/** Low-alpha tint of a token colour, as the web's color-mix does. */
function tint(hex: string, alpha: number) {
	const n = Number.parseInt(hex.slice(1), 16);
	return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * A setup proposal's change on the phone (APP-1176, choice 1A): Verbindingen,
 * then Routes, each row a mark, a word and the actions; VoiceOver reads each
 * row as one sentence. A stale proposal shows what changed above it.
 */
export function SetupCard({ proposal }: { proposal: SetupProposal }) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const [expanded, setExpanded] = useState(false);
	const rows = setupRows(proposal, t, locale);
	const shown = expanded ? rows : rows.slice(0, SETUP_COLLAPSED_ROWS);
	const counts = setupCounts(proposal.change);
	const marks: Record<SetupMark, { bg: string; fg: string }> = {
		added: { bg: tint(colors.ok, 0.14), fg: colors.ok },
		changed: { bg: colors.accentSoft, fg: colors.accentText },
		disabled: { bg: colors.surface2, fg: colors.text2 },
	};
	const groups = [
		{
			key: "connections" as const,
			label: t.setup.connections,
			count: setupGroupCount(t, { added: counts.connectionsAdded }),
		},
		{
			key: "routes" as const,
			label: t.setup.routes,
			count: setupGroupCount(t, {
				added: counts.routesAdded,
				changed: counts.routesChanged,
				disabled: counts.routesDisabled,
			}),
		},
	];
	const stale = proposal.state === "open" ? proposal.stale : null;
	return (
		<View style={styles.wrap}>
			{stale ? <StaleBanner stale={stale} locale={locale} /> : null}
			<View
				style={[
					styles.card,
					{
						backgroundColor: colors.surface,
						borderColor: colors.line2,
						opacity: stale ? 0.6 : 1,
					},
				]}
			>
				{groups.map((group) => {
					const list = shown.filter((row) => row.group === group.key);
					if (list.length === 0) return null;
					return (
						<View key={group.key} style={styles.group}>
							<View style={styles.groupHeader}>
								<AppText variant="footnote" tone="text2" style={styles.bold}>
									{group.label.toUpperCase()}
								</AppText>
								<AppText variant="footnote" tone="text3">
									{group.count}
								</AppText>
							</View>
							{list.map((row) => (
								<Row key={row.key} row={row} tone={marks[row.mark]} />
							))}
						</View>
					);
				})}
				{rows.length > shown.length ? (
					<Pressable
						accessibilityRole="button"
						onPress={() => setExpanded(true)}
						style={styles.more}
					>
						<AppText variant="subheadline" tone="accentText">
							{fmt(t.setup.showAll, { n: rows.length })}
						</AppText>
					</Pressable>
				) : null}
			</View>
		</View>
	);
}

function Row({
	row,
	tone,
}: {
	row: SetupRow;
	tone: { bg: string; fg: string };
}) {
	const { messages: t } = useI18n();
	return (
		<View
			accessible
			accessibilityLabel={setupRowSentence(t, row)}
			style={styles.row}
		>
			<View style={[styles.mark, { backgroundColor: tone.bg }]}>
				<SymbolView
					name={MARK_SYMBOLS[row.mark]}
					size={12}
					tintColor={tone.fg}
				/>
			</View>
			<View style={styles.rowBody}>
				<View style={styles.rowTitle}>
					<AppText variant="subheadline" style={styles.bold}>
						{row.name}
					</AppText>
					<View style={[styles.word, { backgroundColor: tone.bg }]}>
						<AppText variant="footnote" style={{ color: tone.fg }}>
							{t.setup[row.mark]}
						</AppText>
					</View>
				</View>
				{row.group === "routes" ? <MatchLine row={row} /> : null}
				{row.group === "connections" ? (
					<>
						<AppText variant="footnote" tone="text2" mono selectable>
							{row.url}
						</AppText>
						<AppText variant="footnote" tone="text3">
							{row.secretHint
								? fmt(t.setup.secretKept, { last4: row.secretHint })
								: t.setup.secretLater}
						</AppText>
					</>
				) : row.mark === "disabled" ? (
					<AppText variant="footnote" tone="text2">
						{fmt(t.setup.noLongerSends, {
							connection: row.noLongerSends ?? "",
						})}
					</AppText>
				) : (
					<View style={styles.actions}>
						{row.actions.length === 0 ? (
							<AppText variant="footnote" tone="text3">
								{t.setup.noActions}
							</AppText>
						) : (
							row.actions.map((action) => (
								<ActionChip
									key={`${action.type}|${action.target}|${action.template}|${action.diff}`}
									action={action}
								/>
							))
						)}
					</View>
				)}
			</View>
		</View>
	);
}

/** Which items the route takes; a changed match is accented, with what it was. */
function MatchLine({ row }: { row: Extract<SetupRow, { group: "routes" }> }) {
	const { messages: t } = useI18n();
	return (
		<AppText variant="footnote" tone="text2">
			<AppText
				variant="footnote"
				tone={row.matchWas ? "accentText" : "text2"}
				style={row.matchWas ? styles.bold : undefined}
			>
				{fmt(t.setup.matchFor, { match: row.match })}
			</AppText>
			{row.matchWas ? (
				<AppText variant="footnote" tone="text3">
					{` · ${fmt(t.setup.was, { value: row.matchWas })}`}
				</AppText>
			) : null}
		</AppText>
	);
}

function ActionChip({ action }: { action: SetupActionChip }) {
	const { messages: t } = useI18n();
	const colors = useColors();
	const [bg, fg] =
		action.diff === "added"
			? [tint(colors.ok, 0.14), colors.ok]
			: action.diff === "removed"
				? [tint(colors.danger, 0.14), colors.danger]
				: [colors.surface2, colors.text2];
	return (
		<View style={[styles.chip, { backgroundColor: bg }]}>
			<AppText
				variant="footnote"
				style={[
					{ color: fg },
					action.diff === "added" && styles.bold,
					action.diff === "removed" && styles.struck,
				]}
			>
				{action.diff === "added" ? "+ " : ""}
				{setupActionLabel(t, action)}
			</AppText>
		</View>
	);
}

function StaleBanner({
	stale,
	locale,
}: {
	stale: NonNullable<SetupProposal["stale"]>;
	locale: string;
}) {
	const { messages: t } = useI18n();
	const when = (at?: number) =>
		at === undefined
			? { date: "", time: "" }
			: {
					date: new Date(at).toLocaleDateString(locale, {
						day: "numeric",
						month: "short",
					}),
					time: new Date(at).toLocaleTimeString(locale, {
						hour: "2-digit",
						minute: "2-digit",
					}),
				};
	const [title, body] =
		stale.reason === "routeChanged"
			? [
					t.setup.staleRouteTitle,
					fmt(t.setup.staleRoute, { route: stale.name, ...when(stale.at) }),
				]
			: stale.reason === "connectionChanged"
				? [
						t.setup.staleConnectionTitle,
						fmt(t.setup.staleConnection, { connection: stale.name }),
					]
				: [
						t.setup.staleNameTitle,
						fmt(t.setup.staleName, { name: stale.name }),
					];
	return (
		<Banner
			symbol="exclamationmark.arrow.triangle.2.circlepath"
			title={title}
			body={body}
		/>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: 12 },
	card: {
		borderRadius: radius.panel,
		borderWidth: 1,
		padding: 14,
		gap: 16,
	},
	group: { gap: 10 },
	groupHeader: { flexDirection: "row", justifyContent: "space-between" },
	row: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
	mark: {
		width: 22,
		height: 22,
		borderRadius: 6,
		alignItems: "center",
		justifyContent: "center",
	},
	rowBody: { flex: 1, gap: 4 },
	rowTitle: {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 6,
	},
	word: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
	actions: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	chip: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
	bold: { fontWeight: "600" },
	struck: { textDecorationLine: "line-through" },
	more: { minHeight: 44, justifyContent: "center" },
});
