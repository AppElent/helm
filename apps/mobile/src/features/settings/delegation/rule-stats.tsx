import { fmt } from "@helm/core/i18n";
import type { RuleRecentAnswer } from "@helm/core/rule-review";
import { StyleSheet, View } from "react-native";
import { type Rule, useRuleStats } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";

/**
 * V4 on the phone (APP-1624): three stats, "Laatste 4 weken" bars (answered
 * in `line2`, reversed in `danger`) with a legend and totals.
 */
export function RuleStatsSection({ rule }: { rule: Rule }) {
	const { messages: t } = useI18n();
	const s = t.ruleStats;
	const colors = useColors();
	const stats = useRuleStats(rule._id);
	if (!stats) return null;
	const week = stats.weeks[stats.weeks.length - 1] ?? {
		answered: 0,
		reversed: 0,
	};
	// Past the cap the answers are a floor: no share that looks exact.
	const pct =
		week.answered > 0 ? Math.round((week.reversed / week.answered) * 100) : 0;
	const share = week.partial ? "–" : `${pct} %`;
	const max = Math.max(1, ...stats.weeks.map((w) => w.answered));
	const count = (n: number, capped: boolean) =>
		capped ? fmt(s.capped, { n }) : String(n);
	const tiles = [
		{
			label: s.thisWeek,
			value: count(week.answered, Boolean(week.partial)),
			danger: false,
		},
		{
			label: s.reversed,
			value: String(week.reversed),
			danger: week.reversed > 0,
		},
		{ label: s.reversedShare, value: share, danger: false },
	];
	return (
		<GroupedSection header={s.lastWeeks}>
			<View style={styles.body}>
				<View
					accessible
					accessibilityLabel={
						week.partial
							? fmt(s.a11yStatsCapped, { n: week.answered, r: week.reversed })
							: fmt(s.a11yStats, {
									n: week.answered,
									r: week.reversed,
									p: pct,
								})
					}
					style={styles.tiles}
				>
					{tiles.map((tile) => (
						<View
							key={tile.label}
							style={[styles.tile, { backgroundColor: colors.surface2 }]}
						>
							<AppText variant="footnote" tone="text3">
								{tile.label}
							</AppText>
							<AppText
								variant="title"
								tone={tile.danger ? "danger" : "text"}
								style={styles.number}
							>
								{tile.value}
							</AppText>
						</View>
					))}
				</View>
				<View style={styles.bars}>
					{stats.weeks.map((w) => (
						<View
							key={w.label}
							accessible
							accessibilityLabel={fmt(s.a11yWeek, {
								week: w.label.split("-W")[1] ?? w.label,
								n: w.answered,
								r: w.reversed,
							})}
							style={styles.barSlot}
						>
							<View
								style={[
									styles.bar,
									{
										height: `${(w.answered / max) * 100}%`,
										backgroundColor: colors.line2,
									},
								]}
							>
								<View
									style={{
										height: `${w.answered ? (w.reversed / w.answered) * 100 : 0}%`,
										backgroundColor: colors.danger,
									}}
								/>
							</View>
						</View>
					))}
				</View>
				<View style={styles.legend}>
					<View style={styles.legendItem}>
						<View style={[styles.swatch, { backgroundColor: colors.line2 }]} />
						<AppText variant="footnote" tone="text3">
							{s.legendAnswered}
						</AppText>
					</View>
					<View style={styles.legendItem}>
						<View style={[styles.swatch, { backgroundColor: colors.danger }]} />
						<AppText variant="footnote" tone="text3">
							{s.legendReversed}
						</AppText>
					</View>
				</View>
				<AppText variant="footnote" tone="text2">
					{fmt(s.totals, {
						n: count(stats.answered, stats.capped),
						r: count(stats.reversed, Boolean(stats.reversedCapped)),
					})}
				</AppText>
			</View>
		</GroupedSection>
	);
}

/** "Laatste antwoorden": a reversed one struck through, with what the user chose. */
export function RecentAnswersSection({
	answers,
	onOpen,
}: {
	answers: RuleRecentAnswer[] | undefined;
	onOpen: (answer: RuleRecentAnswer) => void;
}) {
	const { messages: t } = useI18n();
	const s = t.ruleStats;
	if (answers === undefined) return null;
	return (
		<GroupedSection header={s.lastAnswers}>
			{answers.length === 0 ? (
				<GroupedRow title={s.noAnswers} />
			) : (
				answers.map((answer) => (
					<GroupedRow
						key={answer.id}
						title={answer.title}
						subtitle={
							answer.reversed ? (
								<View style={styles.reversed}>
									<AppText
										variant="subheadline"
										tone="text3"
										style={styles.struck}
									>
										{answer.choice}
									</AppText>
									<Chip label={s.reversed} tone="danger" />
									<AppText variant="subheadline" tone="text2">
										{answer.replacement
											? fmt(s.youChose, { answer: answer.replacement })
											: s.backInNow}
									</AppText>
								</View>
							) : (
								answer.choice
							)
						}
						// A reversed answer is no item's answer any more: no detail shows it.
						onPress={answer.reversed ? undefined : () => onOpen(answer)}
					/>
				))
			)}
		</GroupedSection>
	);
}

const styles = StyleSheet.create({
	body: { padding: 16, gap: 12 },
	tiles: { flexDirection: "row", gap: 8 },
	tile: { flex: 1, borderRadius: 10, padding: 10, gap: 2 },
	number: { fontVariant: ["tabular-nums"] },
	bars: { flexDirection: "row", height: 72, gap: 12, alignItems: "flex-end" },
	barSlot: { flex: 1, height: "100%", justifyContent: "flex-end" },
	bar: {
		borderTopLeftRadius: 4,
		borderTopRightRadius: 4,
		overflow: "hidden",
		justifyContent: "flex-end",
	},
	legend: { flexDirection: "row", gap: 16 },
	legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
	swatch: { width: 10, height: 10, borderRadius: 2 },
	reversed: {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 6,
	},
	struck: { textDecorationLine: "line-through" },
});
