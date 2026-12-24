import { canReverse, reversibleUntil } from "@helm/core/behalf";
import { fmt } from "@helm/core/i18n";
import type { Answer } from "@helm/core/items";
import { SymbolView } from "expo-symbols";
import { Pressable, StyleSheet, View } from "react-native";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { radius, useColors } from "../../../ui/theme";
import {
	a11yMark,
	answererName,
	aroundAnswer,
	behalfVia,
	defaultWaitMs,
	ruleLine,
	span,
	whenText,
} from "../behalf-text";
import { ReversedChip } from "../components/behalf-mark";

/**
 * N3 / D3: the block "namens jou" in place of "Jouw antwoord". Who chose
 * what, when and under which rule (with the commit on a merge), the reason,
 * then "Kan tot … · Terugdraaien" or, after 24 hours, "Terugdraaien kon tot
 * …" (N6). A reversed answer shows struck through with "teruggedraaid" (N5).
 */
export function BehalfAnswerBlock({
	answer,
	now,
	online,
	onReverse,
}: {
	answer: Answer;
	now: number;
	online: boolean;
	onReverse?: () => void;
}) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const d = t.delegationMobile;
	const via = behalfVia(answer);
	const normalized = { ...answer, via };
	const isDefault = via === "default";
	const when = whenText(answer.at, locale);
	const [before, after] = aroundAnswer(
		isDefault ? t.behalf.byDefault : t.behalf.byAgent,
		{ agent: answererName(answer, t) },
	);
	const meta = isDefault
		? ruleLine(
				t.behalf.afterWait,
				{ when, wait: span(defaultWaitMs(answer), t) },
				answer.rule?.name,
				d.ruleDeleted,
			)
		: [
				ruleLine(t.behalf.meta, { when }, answer.rule?.name, d.ruleDeleted),
				answer.item.kind === "merge" && answer.headSha
					? fmt(t.behalf.commit, { sha: answer.headSha })
					: null,
			]
				.filter(Boolean)
				.join(" · ");
	const reversible = !answer.reversed && canReverse(normalized, now);
	const until = whenText(reversibleUntil(answer), locale);

	return (
		<View
			testID="behalf-block"
			style={[
				styles.card,
				{ backgroundColor: colors.surface, borderColor: colors.line },
			]}
		>
			<View
				accessible
				accessibilityLabel={a11yMark(
					normalized,
					now,
					(at) => whenText(at, locale),
					t,
				)}
				style={styles.top}
			>
				<View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
					<SymbolView
						name={isDefault ? "timer" : "person.crop.circle.badge.checkmark"}
						size={18}
						tintColor={colors.accentText}
					/>
				</View>
				<View style={styles.body}>
					<AppText variant="subheadline">
						{before}
						<AppText
							variant="subheadline"
							inline
							style={[styles.bold, answer.reversed && styles.struck]}
						>
							{answer.choice}
						</AppText>
						{after}
					</AppText>
					{answer.reversed ? <ReversedChip /> : null}
					<AppText variant="footnote" tone="text2">
						{meta}
					</AppText>
					{!isDefault && answer.note ? (
						<AppText variant="footnote" tone="text2">
							{fmt(t.behalf.reason, { reason: answer.note })}
						</AppText>
					) : null}
				</View>
			</View>
			{answer.reversed ? null : (
				<View
					style={[
						styles.footer,
						{ backgroundColor: colors.surface2, borderColor: colors.line },
					]}
				>
					<AppText variant="footnote" tone="text2" style={styles.flex}>
						{reversible
							? fmt(t.behalf.until, { when: until })
							: fmt(t.behalf.passed, { when: until })}
					</AppText>
					{reversible ? (
						<Pressable
							accessibilityRole="button"
							accessibilityState={{ disabled: !online }}
							disabled={!online}
							onPress={onReverse}
							hitSlop={8}
							style={[styles.reverse, !online && styles.dimmed]}
						>
							<SymbolView
								name="arrow.uturn.backward"
								size={14}
								tintColor={colors.accentText}
							/>
							<AppText
								variant="subheadline"
								tone="accentText"
								style={styles.bold}
							>
								{t.behalf.reverse}
							</AppText>
						</Pressable>
					) : null}
				</View>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	card: {
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	top: { flexDirection: "row", gap: 10, padding: 12 },
	icon: {
		width: 28,
		height: 28,
		borderRadius: radius.control,
		alignItems: "center",
		justifyContent: "center",
	},
	body: { flex: 1, gap: 4 },
	bold: { fontWeight: "600" },
	struck: { textDecorationLine: "line-through" },
	footer: {
		flexDirection: "row",
		alignItems: "center",
		flexWrap: "wrap",
		gap: 8,
		paddingHorizontal: 12,
		paddingVertical: 8,
		borderTopWidth: StyleSheet.hairlineWidth,
	},
	flex: { flex: 1, minWidth: 140 },
	reverse: {
		flexDirection: "row",
		alignItems: "center",
		gap: 4,
		minHeight: 44,
	},
	dimmed: { opacity: 0.4 },
});
