import { fmt } from "@helm/core/i18n";
import { answerMeta } from "@helm/core/issue-refs";
import type { DeliveryState } from "@helm/core/items";
import {
	answerState,
	type DayKey,
	groupAnswersByDay,
} from "@helm/core/phone-inbox";
import { isSectionKey } from "@helm/core/sections";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { useAnswers } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip, type ChipTone } from "../../../ui/chip";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";

export const STATE_TONE: Record<DeliveryState, ChipTone> = {
	done: "ok",
	pending: "neutral",
	failed: "danger",
};

/** Beantwoord (B1): by day, each answer with its delivery state. */
export function AnsweredScreen({ section }: { section?: string }) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const now = useNow();
	const all = useAnswers();
	const answers = (all ?? []).filter(
		(answer) => !isSectionKey(section) || answer.item.section === section,
	);
	const groups = groupAnswersByDay(
		answers,
		now,
		new Date(now).getTimezoneOffset(),
	);
	const dayLabel = (day: DayKey) =>
		day.type === "today"
			? t.answered.today
			: day.type === "yesterday"
				? t.answered.yesterday
				: new Date(day.at).toLocaleDateString(locale, {
						weekday: "long",
						day: "numeric",
						month: "long",
					});

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{isSectionKey(section) ? (
				<AppText variant="subheadline" tone="text2" style={styles.inset}>
					{t.sections[section]}
				</AppText>
			) : null}
			{all !== undefined && answers.length === 0 ? (
				<View style={styles.empty}>
					<AppText tone="text2">{t.answered.empty}</AppText>
				</View>
			) : null}
			{groups.map((group) => (
				<GroupedSection key={dayLabel(group.day)} header={dayLabel(group.day)}>
					{group.answers.map((answer) => {
						const state = answerState(answer);
						const time = new Date(answer.at).toLocaleTimeString(locale, {
							hour: "2-digit",
							minute: "2-digit",
						});
						return (
							<GroupedRow
								key={answer.id}
								title={answer.item.title}
								subtitle={[
									answerMeta(
										{ choice: answer.choice, time, refs: answer.item.refs },
										{
											withIssues: t.answered.row,
											withoutIssues: t.answered.rowNoIssue,
										},
										t.issueRefs,
									),
									answer.delegate &&
										fmt(t.delegationMobile.markAgent, {
											agent: answer.delegate.name,
										}),
								]
									.filter(Boolean)
									.join(" · ")}
								accessory={
									<Chip
										label={t.answered.states[state]}
										tone={STATE_TONE[state]}
									/>
								}
								onPress={() =>
									router.push({
										pathname: "/beantwoord/[id]",
										params: { id: answer.id },
									})
								}
							/>
						);
					})}
				</GroupedSection>
			))}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 120, gap: 24 },
	inset: { paddingHorizontal: 4 },
	empty: { alignItems: "center", padding: 32 },
});
