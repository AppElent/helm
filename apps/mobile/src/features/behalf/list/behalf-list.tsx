import { fmt } from "@helm/core/i18n";
import { issueRefs } from "@helm/core/issue-refs";
import type { Answer } from "@helm/core/items";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { type BehalfEntry, useBehalf } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useNow } from "../../../ui/use-now";
import {
	a11yMark,
	behalfGroups,
	span,
	timeLeft,
	timeText,
	whenText,
} from "../behalf-text";
import { BehalfMark, ReversedChip } from "../components/behalf-mark";

/**
 * N2, "Namens jou": answers on the user's behalf from the last 24 hours.
 * Opened from the quiet row in Nu and as the filter in Beantwoord. Each row
 * has the mark and the time left to reverse; reversed ones are grouped below.
 */
export function BehalfList() {
	const { messages: t, locale } = useI18n();
	const router = useRouter();
	const now = useNow(30_000);
	const entries = useBehalf();
	const { open, reversed } = behalfGroups(entries ?? [], now);
	const meta = (answer: Answer, struck = false) => {
		const issue = issueRefs(answer.item.refs)[0]?.externalId;
		const rest = [timeText(answer.at, locale), issue]
			.filter(Boolean)
			.join(" · ");
		return (
			<AppText variant="footnote" tone="text2">
				<AppText
					variant="footnote"
					inline
					tone="text2"
					style={struck ? styles.struck : undefined}
				>
					{answer.choice}
				</AppText>
				{` · ${rest}`}
			</AppText>
		);
	};
	const row = (entry: BehalfEntry) => {
		const { answer } = entry;
		const left = timeLeft(answer, now);
		const sentence = a11yMark(answer, now, (at) => whenText(at, locale), t);
		return (
			<GroupedRow
				key={answer.id}
				accessibilityLabel={`${answer.item.title}. ${sentence}`}
				title={
					<AppText variant="headline" numberOfLines={2}>
						{answer.item.title}
					</AppText>
				}
				subtitle={
					<View style={styles.sub}>
						{meta(answer, answer.reversed)}
						<View style={styles.chips}>
							{answer.reversed ? <ReversedChip /> : null}
							<BehalfMark answer={answer} />
						</View>
					</View>
				}
				detail={
					left === null
						? undefined
						: fmt(t.behalf.timeLeft, { time: span(left, t) })
				}
				onPress={() => {
					// A reversed answer opens what replaced it, or the item back in Nu.
					if (answer.reversed && !entry.replacement) {
						router.push({
							pathname: "/item/[id]",
							params: { id: answer.itemId },
						});
						return;
					}
					router.push({
						pathname: "/beantwoord/[id]",
						params: { id: entry.replacement?.id ?? answer.id },
					});
				}}
			/>
		);
	};

	return (
		<View style={styles.list}>
			<AppText variant="subheadline" tone="text2" style={styles.inset}>
				{t.behalf.listIntro}
			</AppText>
			{entries !== undefined && open.length === 0 && reversed.length === 0 ? (
				<View style={styles.empty}>
					<AppText tone="text2">{t.answered.empty}</AppText>
				</View>
			) : null}
			{open.length > 0 ? (
				<GroupedSection footer={t.behalf.listFoot}>
					{open.map(row)}
				</GroupedSection>
			) : null}
			{reversed.length > 0 ? (
				<GroupedSection header={t.behalf.reversedGroup}>
					{reversed.map(row)}
				</GroupedSection>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	list: { gap: 24 },
	inset: { paddingHorizontal: 4 },
	empty: { alignItems: "center", padding: 32 },
	sub: { gap: 4 },
	// Wrap at large Dynamic Type sizes.
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	struck: { textDecorationLine: "line-through" },
});
