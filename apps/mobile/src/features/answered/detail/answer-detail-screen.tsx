import { canReverse, isBehalf } from "@helm/core/behalf";
import { fmt } from "@helm/core/i18n";
import { answerState } from "@helm/core/phone-inbox";
import { writesFieldsDirectly } from "@helm/core/sections";
import { useNetworkState } from "expo-network";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import {
	useAnswer,
	useHelmActions,
	useReversed,
	useSetupProposal,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { Chip } from "../../../ui/chip";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { PrimaryButton } from "../../../ui/primary-button";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";
import { BehalfAnswerBlock } from "../../behalf/answer/behalf-answer-block";
import { behalfVia } from "../../behalf/behalf-text";
import { BehalfMark, ReversedChip } from "../../behalf/components/behalf-mark";
import { NoteHistory } from "../../items/components/note-history";
import { SetupCard } from "../../items/detail/setup-card";
import { SetupOutcome } from "../../items/detail/setup-outcome";
import { RowIssues } from "../../items/row/row-issues";
import { STATE_TONE } from "../list/answered-screen";

/** Beantwoord detail (B2): your answer and what Helm did with it. */
export function AnswerDetailScreen({ id }: { id: string }) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const actions = useHelmActions();
	const answer = useAnswer(id);
	const proposal = useSetupProposal({
		id: answer?.itemId ?? "",
		kind: answer?.item.kind ?? "choice",
	});
	const reversed = useReversed(answer?.itemId ?? "");
	const now = useNow(30_000);
	const network = useNetworkState();
	const online = network.isConnected !== false;
	const [busy, setBusy] = useState<"reopen" | "resend" | null>(null);
	// Wait for the proposal, so the plain answer never flashes before the callout.
	if (!answer || proposal === undefined) {
		return (
			<View style={[styles.missing, { backgroundColor: colors.bg }]}>
				<AppText tone="text2">
					{answer === null ? t.item.notFound : t.common.loading}
				</AppText>
			</View>
		);
	}
	const state = answerState(answer);
	const setup = proposal && proposal.state !== "open" ? proposal : null;
	const via = behalfVia(answer);
	const behalf = isBehalf(via);
	// A reversed answer is in its item's history too: show it once.
	const history = (reversed ?? []).filter((old) => old.id !== answer.id);
	const reversible = canReverse({ ...answer, via }, now);
	const at = (time: number) =>
		new Date(time).toLocaleString(locale, {
			day: "numeric",
			month: "short",
			hour: "2-digit",
			minute: "2-digit",
		});

	const run = async (kind: "reopen" | "resend") => {
		setBusy(kind);
		try {
			await (kind === "reopen"
				? actions.reopen(answer.id)
				: actions.resend(answer.id));
			// Push, not replace: `item/[id]` sits next to the tabs, so replace would drop them.
			if (kind === "reopen")
				router.push({
					pathname: "/item/[id]",
					params: { id: answer.itemId },
				});
		} catch {
			Alert.alert(t.common.error);
		} finally {
			setBusy(null);
		}
	};

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<View style={styles.block}>
				<AppText variant="title" accessibilityRole="header">
					{answer.item.title}
				</AppText>
				<View style={styles.chips}>
					<RowIssues refs={answer.item.refs} />
					{behalf ? <BehalfMark answer={{ ...answer, via }} short /> : null}
					{!behalf && history.length > 0 ? <ReversedChip /> : null}
					{setup ? <Chip label={t.setup.kindChip} /> : null}
					{answer.item.app ? <Chip label={answer.item.app} /> : null}
					<Chip label={t.answered.states[state]} tone={STATE_TONE[state]} />
				</View>
			</View>

			{/* N7: the usual offline banner; Terugdraaien waits for the network. */}
			{!online && reversible ? (
				<Banner symbol="wifi.slash" tone="neutral" body={t.behalf.offline} />
			) : null}

			{history.map((old) => (
				<BehalfAnswerBlock
					key={old.id}
					answer={old}
					now={now}
					online={online}
				/>
			))}

			{setup ? (
				<>
					<SetupOutcome proposal={setup} answeredAt={answer.at} />
					<SetupCard proposal={setup} />
				</>
			) : null}

			{/* The callout already says what you chose; keep this for a note. */}
			{setup && !answer.note ? null : behalf ? (
				<BehalfAnswerBlock
					answer={answer}
					now={now}
					online={online}
					onReverse={() =>
						router.push({
							pathname: "/terugdraaien/[id]",
							params: { id: answer.id, itemId: answer.itemId },
						})
					}
				/>
			) : (
				<GroupedSection header={t.answered.yourAnswer}>
					<GroupedRow
						title={answer.choice}
						subtitle={
							answer.headSha
								? `${at(answer.at)} · ${answer.headSha}`
								: at(answer.at)
						}
					/>
					{answer.checkResults?.map((r) => (
						<GroupedRow
							key={r.id}
							title={
								<AppText>
									{[r.scenario, r.expected, t.item[r.result], r.comment]
										.filter(Boolean)
										.join("\n")}
								</AppText>
							}
						/>
					))}
					{answer.note ? <GroupedRow title={answer.note} /> : null}
				</GroupedSection>
			)}

			{/* The notes sent before the answer stay part of its history. */}
			<NoteHistory itemId={answer.itemId} />

			<GroupedSection
				header={fmt(t.answered.whatHelmDid, {
					section: t.sections[answer.item.section],
				})}
			>
				{answer.deliveries.map((delivery) => (
					<GroupedRow
						key={delivery.id}
						symbol={
							delivery.state === "done"
								? "checkmark.circle"
								: delivery.state === "failed"
									? "xmark.octagon"
									: "clock"
						}
						symbolTint={
							delivery.state === "done"
								? colors.ok
								: delivery.state === "failed"
									? colors.danger
									: colors.text3
						}
						title={`${t.answered.actions[delivery.action]} · ${delivery.target}`}
						subtitle={[
							delivery.at ? at(delivery.at) : t.answered.states.pending,
							delivery.lastError ?? delivery.result,
						]
							.filter(Boolean)
							.join(" · ")}
					/>
				))}
				{answer.deliveries.length === 0 &&
				writesFieldsDirectly(answer.item.section) ? (
					<GroupedRow
						symbol="checkmark.circle"
						symbolTint={colors.ok}
						title={t.answered.fieldsDirect}
					/>
				) : answer.deliveries.length === 0 && !answer.pulledViaMcpAt ? (
					<GroupedRow
						symbol="clock"
						symbolTint={colors.text3}
						title={t.answered.noDeliveries}
					/>
				) : null}
				{answer.pulledViaMcpAt ? (
					<GroupedRow
						symbol="arrow.down.circle"
						title={t.answered.pulledViaMcp}
						subtitle={at(answer.pulledViaMcpAt)}
					/>
				) : null}
			</GroupedSection>

			{state === "failed" ? (
				<View style={styles.block}>
					{/* The server never reopens a setup item: its change is settled. */}
					{answer.item.kind === "setup" ? null : (
						<PrimaryButton
							label={t.answered.reopen}
							busy={busy === "reopen"}
							onPress={() => void run("reopen")}
						/>
					)}
					<SmallButton
						label={t.answered.resend}
						busy={busy === "resend"}
						grow
						onPress={() => void run("resend")}
					/>
				</View>
			) : null}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 120, gap: 24 },
	missing: { flex: 1, alignItems: "center", justifyContent: "center" },
	block: { gap: 10 },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
});
