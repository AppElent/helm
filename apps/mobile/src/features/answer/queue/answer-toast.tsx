import { fmt } from "@helm/core/i18n";
import { itemName } from "@helm/core/issue-refs";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMessages } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { radius, useColors } from "../../../ui/theme";
import { type QueuedAnswer, secondsLeft } from "./answer-queue-state";

const TAB_BAR = 56;

/** "{Optie} · {ID}", "Tik voor notitie", a countdown and "Ongedaan" (step 4). */
export function AnswerToast({
	entry,
	onUndo,
	onRetry,
	onNote,
}: {
	entry: QueuedAnswer;
	onUndo: () => void;
	onRetry: () => void;
	onNote: () => void;
}) {
	const t = useMessages();
	const colors = useColors();
	const insets = useSafeAreaInsets();
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 250);
		return () => clearInterval(timer);
	}, []);
	const failed = entry.phase === "failed";
	const left = entry.paused ? null : secondsLeft(entry, now);
	const { reverse } = entry;
	const name = itemName(entry.subject, t.issueRefs);
	// N5: a reversal names the new answer and who gets it; its note is set.
	const title = failed
		? t.answer.notSent
		: reverse
			? reverse.later
				? fmt(t.behalf.undoLaterTitle, { title: name })
				: fmt(t.behalf.undoTitle, { answer: entry.choice })
			: fmt(t.answer.toast, { option: entry.choice, id: name });
	const subtitle = reverse
		? fmt(reverse.later ? t.behalf.undoLaterBody : t.behalf.undoBody, {
				agent: reverse.agent,
			})
		: entry.input.note
			? `“${entry.input.note}”`
			: t.answer.tapForNote;

	return (
		<View
			pointerEvents="box-none"
			style={[styles.wrap, { bottom: insets.bottom + TAB_BAR + 8 }]}
		>
			<View
				accessibilityLiveRegion="polite"
				style={[styles.toast, { backgroundColor: colors.text }]}
			>
				<Pressable
					accessibilityRole="button"
					accessibilityHint={
						failed || reverse ? undefined : t.answer.tapForNote
					}
					disabled={failed || Boolean(reverse) || entry.phase !== "undo"}
					onPress={onNote}
					style={styles.body}
				>
					<AppText
						variant="subheadline"
						style={{ color: colors.bg }}
						numberOfLines={1}
					>
						{title}
					</AppText>
					{failed ? null : (
						<AppText variant="footnote" style={{ color: colors.text3 }}>
							{subtitle}
						</AppText>
					)}
				</Pressable>
				{entry.phase === "sending" ? (
					<ActivityIndicator color={colors.bg} />
				) : failed ? (
					<ToastAction label={t.answer.retry} onPress={onRetry} />
				) : (
					<>
						<View style={[styles.ring, { borderColor: colors.accent }]}>
							<AppText variant="footnote" style={{ color: colors.bg }}>
								{left ?? "‖"}
							</AppText>
						</View>
						<ToastAction
							label={reverse ? t.behalf.undo : t.answer.undo}
							onPress={onUndo}
						/>
					</>
				)}
			</View>
		</View>
	);
}

function ToastAction({
	label,
	onPress,
}: {
	label: string;
	onPress: () => void;
}) {
	const colors = useColors();
	return (
		<Pressable
			accessibilityRole="button"
			onPress={onPress}
			hitSlop={8}
			style={styles.action}
		>
			<AppText variant="headline" style={{ color: colors.accent }}>
				{label}
			</AppText>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	wrap: { position: "absolute", left: 12, right: 12 },
	toast: {
		borderRadius: radius.panel,
		paddingVertical: 10,
		paddingHorizontal: 14,
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		shadowColor: "#000",
		shadowOpacity: 0.2,
		shadowRadius: 12,
		shadowOffset: { width: 0, height: 4 },
	},
	body: { flex: 1, gap: 2 },
	ring: {
		width: 26,
		height: 26,
		borderRadius: 13,
		borderWidth: 2,
		alignItems: "center",
		justifyContent: "center",
	},
	action: { minHeight: 44, justifyContent: "center" },
});
