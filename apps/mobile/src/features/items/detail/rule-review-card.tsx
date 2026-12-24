import { fmt } from "@helm/core/i18n";
import { TIERS } from "@helm/core/model";
import {
	describeChange,
	type ReviewCopy,
	type RuleReviewView,
	reviewChangeRow,
	reviewReason,
} from "@helm/core/rule-review";
import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { type Messages, useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { Chip } from "../../../ui/chip";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { radius, useColors } from "../../../ui/theme";

export function reviewCopy(t: Messages): ReviewCopy {
	return {
		...t.ruleReview,
		sections: t.sections,
		tiers: Object.fromEntries(
			TIERS.map((tier) => [tier, t.triage.risks[tier].toLowerCase()]),
		) as ReviewCopy["tiers"],
	};
}

/**
 * The weekly suggestion on the phone (APP-1624, K1–K4): three stats, the
 * change in the setup card's style with its reason, the stale callout, and
 * after a decision what happened, with a link to the rule.
 */
export function RuleReviewCard({ review }: { review: RuleReviewView }) {
	const { messages: t, locale } = useI18n();
	const m = t.ruleReview;
	const colors = useColors();
	const router = useRouter();
	const copy = reviewCopy(t);
	const { stats, proposal } = review;
	const share =
		stats.answered > 0
			? Math.round((stats.reversed / stats.answered) * 100)
			: 0;
	const row = reviewChangeRow(review, copy);
	const open = review.state === "open";
	const stale = open && review.stale && review.rule !== null;
	const gone = (open || review.state === "obsolete") && review.rule === null;
	const title =
		proposal.op === "widen"
			? m.widen
			: proposal.op === "narrow"
				? m.narrow
				: m.disableTitle;
	const at = (ms: number) => ({
		date: new Date(ms).toLocaleDateString(locale, {
			day: "numeric",
			month: "short",
		}),
		time: new Date(ms).toLocaleTimeString(locale, {
			hour: "2-digit",
			minute: "2-digit",
		}),
	});
	const outcome =
		review.state === "applied" && proposal.op !== "disable"
			? fmt(proposal.op === "widen" ? m.applied : m.appliedNarrow, {
					...at(review.updatedAt),
					change: describeChange(review.before, proposal.match, copy),
				})
			: review.state === "kept"
				? fmt(m.kept, at(review.updatedAt))
				: review.state === "disabled"
					? fmt(m.disabled, at(review.updatedAt))
					: null;
	return (
		<View style={styles.wrap}>
			<View style={styles.stats}>
				<Chip label={fmt(m.answered, { n: stats.answered })} />
				<Chip
					label={fmt(m.reversed, { n: stats.reversed })}
					tone={stats.reversed > 0 ? "danger" : "neutral"}
				/>
				<Chip
					label={
						proposal.op === "widen"
							? fmt(m.quietWeeks, { n: stats.quietWeeks })
							: fmt(m.reversedShare, { p: share })
					}
				/>
				{stale ? <Chip label={m.staleChip} tone="accent" /> : null}
			</View>
			{stale ? (
				<Banner
					symbol="exclamationmark.arrow.triangle.2.circlepath"
					body={fmt(m.stale, {
						when: review.ruleUpdatedAt
							? `${at(review.ruleUpdatedAt).date} ${at(review.ruleUpdatedAt).time}`
							: "",
					})}
				/>
			) : null}
			{gone ? <Banner symbol="trash" tone="neutral" body={m.ruleGone} /> : null}
			<View
				accessible
				style={[
					styles.card,
					{
						backgroundColor: colors.surface,
						borderColor: colors.line2,
						opacity: stale || gone ? 0.6 : 1,
					},
				]}
			>
				<View style={styles.header}>
					<AppText variant="footnote" tone="text2" style={styles.bold}>
						{title.toUpperCase()}
					</AppText>
					{row ? (
						<AppText variant="footnote" tone="text3">
							{m.changed}
						</AppText>
					) : null}
				</View>
				{row ? (
					<View style={styles.change}>
						<AppText variant="footnote" tone="text3">
							{row.field}
						</AppText>
						<View style={styles.values}>
							<AppText tone="text3" style={styles.struck}>
								{row.was}
							</AppText>
							<View style={styles.becomes}>
								<SymbolView name="plus" size={13} tintColor={colors.ok} />
								<AppText variant="headline">{row.becomes}</AppText>
							</View>
						</View>
					</View>
				) : null}
				<AppText variant="subheadline" tone="text2">
					{reviewReason(review, copy)}
				</AppText>
			</View>
			{outcome ? (
				<GroupedSection>
					<GroupedRow
						symbol={
							review.state === "applied" ? "checkmark.circle" : "info.circle"
						}
						symbolTint={review.state === "applied" ? colors.ok : undefined}
						title={outcome}
					/>
					{review.rule ? (
						<GroupedRow
							title={m.viewRule}
							tone="accentText"
							onPress={() =>
								router.push({
									pathname: "/instellingen/namens-jou/[id]",
									params: { id: review.ruleId },
								})
							}
						/>
					) : null}
				</GroupedSection>
			) : null}
			<AppText variant="footnote" tone="text3" style={styles.footer}>
				{m.footer}
			</AppText>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: 12 },
	stats: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	card: { borderRadius: radius.panel, borderWidth: 1, padding: 14, gap: 12 },
	header: { flexDirection: "row", justifyContent: "space-between" },
	bold: { fontWeight: "600" },
	change: { gap: 4 },
	values: {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 8,
	},
	struck: { textDecorationLine: "line-through" },
	becomes: { flexDirection: "row", alignItems: "center", gap: 4 },
	footer: { paddingHorizontal: 16 },
});
