import { canReverse } from "@helm/core/behalf";
import { fmt } from "@helm/core/i18n";
import type { Answer } from "@helm/core/items";
import { useNetworkState } from "expo-network";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useAnswer, useItem } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { SmallButton } from "../../../ui/small-button";
import { radius, type, useColors } from "../../../ui/theme";
import { useAnswerQueue } from "../../answer/queue/answer-queue";
import type { ReversePick } from "../../answer/queue/answer-queue-state";
import { recipientName, timeText } from "../behalf-text";

/** The option the agent or Helm picked, by index or else by its label. */
export function chosenIndex(
	answer: Pick<Answer, "choiceIndex" | "choice" | "item">,
): number | undefined {
	if (answer.choiceIndex !== undefined && answer.choiceIndex >= 0)
		return answer.choiceIndex;
	const index =
		answer.item.options?.findIndex(
			(option) => option.label === answer.choice,
		) ?? -1;
	return index >= 0 ? index : undefined;
}

/**
 * The reverse sheet (APP-1623, N4/N4a): the user's own choice instead of the
 * one made on their behalf, or "Later beslissen". Picking closes the sheet
 * and starts the 5 s undo toast; Face ID first for a merge or release.
 */
export function ReverseSheetScreen({
	answerId,
	itemId,
}: {
	answerId: string;
	/** Finds an answer on neither list (older than both, within 24 hours). */
	itemId?: string;
}) {
	const answer = useAnswer(answerId, itemId);
	if (!answer) return null;
	return <ReverseSheet answer={answer} />;
}

function ReverseSheet({ answer }: { answer: Answer }) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const queue = useAnswerQueue();
	const network = useNetworkState();
	const item = useItem(answer.itemId);
	// A reversal dropped within its undo window left its note here.
	const [note, setNote] = useState(() => queue.draftFor(answer.itemId) ?? "");
	const [busy, setBusy] = useState<ReversePick | null>(null);

	const asker = item?.origin.type === "mcp" ? item.origin.client : undefined;
	const agent = recipientName(asker, t);
	const offline = network.isConnected === false;
	const open = canReverse(answer, Date.now());
	const disabled = offline || !open || busy !== null;
	const chosen = chosenIndex(answer);

	const pick = async (choice: ReversePick) => {
		setBusy(choice);
		try {
			const queued = await queue.reverse(
				answer,
				choice,
				note.trim() || undefined,
				agent,
			);
			if (queued) router.back();
		} finally {
			setBusy(null);
		}
	};

	return (
		<ScrollView
			testID="reverse-sheet"
			contentContainerStyle={styles.content}
			keyboardShouldPersistTaps="handled"
		>
			<AppText variant="title" accessibilityRole="header">
				{t.behalf.reverse}
			</AppText>
			<AppText tone="text2">{fmt(t.behalf.reverseIntro, { agent })}</AppText>
			{offline ? (
				<Banner symbol="wifi.slash" tone="neutral" body={t.behalf.offline} />
			) : null}
			{answer.ack?.outcome === "done" ? (
				<View testID="reverse-acted">
					<Banner
						symbol="exclamationmark.triangle"
						tone="danger"
						body={fmt(t.behalf.acted, {
							ack: answer.ack.result ?? t.behalf.ackDone,
							time: timeText(answer.ack.at, locale),
						})}
					/>
				</View>
			) : null}
			<GroupedSection>
				{(answer.item.options ?? []).map((option, index) =>
					index === chosen ? (
						<GroupedRow
							key={option.label}
							symbol="checkmark.circle.fill"
							title={option.label}
							subtitle={fmt(t.behalf.chosenBy, {
								agent: answer.delegate?.name ?? t.behalf.helm,
							})}
							accessibilityLabel={`${option.label}, ${fmt(t.behalf.chosenBy, {
								agent: answer.delegate?.name ?? t.behalf.helm,
							})}`}
						/>
					) : (
						<GroupedRow
							key={option.label}
							title={option.label}
							subtitle={option.consequence}
							accessory={
								<SmallButton
									label={t.behalf.choose}
									disabled={disabled}
									onPress={() => void pick(index)}
								/>
							}
						/>
					),
				)}
				<GroupedRow
					title={t.behalf.decideLater}
					subtitle={
						note.trim()
							? `${t.behalf.laterHint} ${t.behalf.laterNoNote}`
							: t.behalf.laterHint
					}
					accessory={
						<SmallButton
							label={t.behalf.choose}
							disabled={disabled}
							onPress={() => void pick("later")}
						/>
					}
				/>
			</GroupedSection>
			<TextInput
				value={note}
				onChangeText={setNote}
				// "Later beslissen" sends no note.
				editable={busy !== "later"}
				placeholder={t.behalf.note}
				accessibilityLabel={t.behalf.note}
				placeholderTextColor={colors.text3}
				multiline
				style={[
					type.body,
					styles.note,
					{
						color: colors.text,
						backgroundColor: colors.surface,
						borderColor: colors.line,
					},
				]}
			/>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 20, gap: 14 },
	note: {
		borderRadius: radius.control,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 12,
		minHeight: 64,
	},
});
