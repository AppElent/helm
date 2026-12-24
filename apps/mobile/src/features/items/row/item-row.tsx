import { fmt } from "@helm/core/i18n";
import { issueRefs, rowIssues } from "@helm/core/issue-refs";
import type { Item } from "@helm/core/items";
import { promptPreview } from "@helm/core/model";
import {
	optionEnabled,
	rowAction,
	rowTitle,
	waitLabel,
	waitTemplate,
} from "@helm/core/phone-inbox";
import { showsEstimate } from "@helm/core/sections";
import { setupChangesText, setupCounts } from "@helm/core/setup";
import * as Clipboard from "expo-clipboard";
import { Link, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import ReanimatedSwipeable, {
	type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSetupProposal } from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Chip } from "../../../ui/chip";
import { deviceOpeners } from "../../../ui/device-openers";
import { openLink } from "../../../ui/open-link";
import { SectionTile } from "../../../ui/section-tile";
import { SmallButton } from "../../../ui/small-button";
import { useColors } from "../../../ui/theme";
import { useAnswerQueue } from "../../answer/queue/answer-queue";
import { DefaultChip } from "../../behalf/default/default-chip";
import { setLater } from "./later-store";
import { RowIssues } from "./row-issues";
import { priorityName, unsureChip } from "./triage-meta";

/**
 * One item in Nu or a section (Row anatomy): tile, title, question, meta,
 * and a chevron, or the one-tap buttons on their own line below the text.
 * Leading swipe reveals the recommendation without sending; trailing swipe
 * reveals Later and Open; long press lists every option.
 */
export function ItemRow({
	item,
	now,
	stacked = false,
}: {
	item: Item;
	now: number;
	stacked?: boolean;
}) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const queue = useAnswerQueue();
	const swipe = useRef<SwipeableMethods>(null);
	const pending = queue.pendingFor(item.id);
	const action = rowAction(item);
	const wait = waitLabel(item.createdAt, now);
	// The first issue with its best link (APP-1993), else an error ref.
	const issue =
		issueRefs(item.refs)[0] ?? item.refs.find((ref) => ref.kind === "error");
	const issues = rowIssues(item.refs);
	const href = { pathname: "/item/[id]", params: { id: item.id } } as const;
	// A triaged issue in Nu shows why it waits and its priority (W3).
	const unsure =
		item.section === "triaged" ? unsureChip(t, item.uncertainty) : undefined;
	const priority = priorityName(t, item.triage?.priority);
	const setup = useSetupProposal(item);
	// Prompts share one question, so their row shows the command or plan (APP-1838).
	const subtitle = promptPreview(item) ?? item.question ?? item.summary;

	const answer = (index: number) => {
		swipe.current?.close();
		void queue.submit(item, index);
	};

	const leading =
		action.type === "oneTap"
			? () => (
					<View
						accessibilityElementsHidden
						style={[styles.swipeAction, { backgroundColor: colors.accent }]}
					>
						<Pressable
							accessibilityRole="button"
							onPress={() => answer(action.primary)}
							style={styles.swipeButton}
						>
							<AppText variant="headline" style={{ color: colors.onAccent }}>
								{item.options[action.primary]?.label}
							</AppText>
						</Pressable>
					</View>
				)
			: undefined;

	const trailing = () => (
		<View accessibilityElementsHidden style={styles.trailingActions}>
			<Pressable
				accessibilityRole="button"
				onPress={() => {
					swipe.current?.close();
					setLater(item.id);
				}}
				style={[styles.swipeButton, { backgroundColor: colors.text3 }]}
			>
				<AppText variant="headline" style={{ color: colors.bg }}>
					{t.inbox.later}
				</AppText>
			</Pressable>
			<Pressable
				accessibilityRole="button"
				onPress={() => {
					swipe.current?.close();
					router.push(href);
				}}
				style={[styles.swipeButton, { backgroundColor: colors.text2 }]}
			>
				<AppText variant="headline" style={{ color: colors.bg }}>
					{t.inbox.open}
				</AppText>
			</Pressable>
		</View>
	);

	return (
		<ReanimatedSwipeable
			ref={swipe}
			friction={1.6}
			leftThreshold={60}
			rightThreshold={60}
			overshootLeft={false}
			overshootRight={false}
			renderLeftActions={leading}
			renderRightActions={trailing}
		>
			<View
				testID="item-row"
				style={[
					styles.row,
					stacked && styles.stacked,
					{ backgroundColor: colors.surface },
				]}
			>
				<Link href={href} asChild>
					<Link.Trigger>
						<Pressable
							style={StyleSheet.flatten([
								styles.press,
								pending && styles.dimmed,
							])}
						>
							<SectionTile
								section={item.section}
								kind={item.kind}
								accent={item.blocksWork}
							/>
							<View style={styles.body}>
								<AppText variant="headline" numberOfLines={1}>
									{rowTitle(item.title, issues?.first ?? "")}
								</AppText>
								{subtitle ? (
									<AppText
										variant="subheadline"
										tone="text2"
										mono={item.kind === "permission"}
										numberOfLines={1}
									>
										{subtitle}
									</AppText>
								) : null}
								<View
									testID="row-meta"
									style={[
										styles.meta,
										item.kind === "setup" && styles.metaWrap,
									]}
								>
									{issues ? (
										<View style={styles.issues}>
											<RowIssues refs={item.refs} />
										</View>
									) : null}
									{item.kind === "setup" ? (
										<View style={styles.fixed}>
											<Chip label={t.setup.kindChip} />
										</View>
									) : null}
									{item.kind === "ruleReview" ? (
										<View style={styles.fixed}>
											<Chip label={t.ruleReview.kindChip} />
										</View>
									) : null}
									{setup ? (
										<AppText
											variant="footnote"
											tone="text2"
											numberOfLines={1}
											style={styles.fixed}
										>
											{setupChangesText(
												locale,
												t,
												setupCounts(setup.change).total,
											)}
										</AppText>
									) : null}
									{setup?.state === "open" && setup.stale ? (
										<View style={styles.fixed}>
											<Chip label={t.setup.staleChip} tone="danger" />
										</View>
									) : null}
									{item.blocksWork ? (
										<View style={styles.fixed}>
											<Chip label={t.inbox.blocksWork} tone="accent" />
										</View>
									) : null}
									{item.defaultAnswer?.at && item.defaultAnswer.at > now ? (
										<View style={styles.fixed}>
											<DefaultChip at={item.defaultAnswer.at} now={now} />
										</View>
									) : null}
									{unsure ? (
										<View style={styles.fixed}>
											<Chip label={unsure} tone="accent" />
										</View>
									) : null}
									{item.app ? (
										<View style={styles.app}>
											<View
												style={[styles.dot, { backgroundColor: colors.accent }]}
											/>
											<AppText
												variant="footnote"
												tone="text2"
												numberOfLines={1}
												style={styles.shrink}
											>
												{item.app}
											</AppText>
										</View>
									) : null}
									{priority ? (
										<AppText
											variant="footnote"
											tone="text2"
											numberOfLines={1}
											style={styles.fixed}
										>
											{priority}
										</AppText>
									) : null}
									<AppText
										variant="footnote"
										tone={wait.overdue ? "danger" : "text3"}
										numberOfLines={1}
										style={styles.fixed}
									>
										{fmt(waitTemplate(wait.unit, t.inbox), { n: wait.value })}
									</AppText>
									{item.estimateMinutes && showsEstimate(item.section) ? (
										<AppText
											variant="footnote"
											tone="text3"
											numberOfLines={1}
											style={styles.shrink}
										>
											{fmt(t.inbox.estimate, { n: item.estimateMinutes })}
										</AppText>
									) : null}
								</View>
							</View>
							{action.type === "oneTap" ? null : (
								<SymbolView
									name="chevron.right"
									size={13}
									tintColor={colors.text3}
								/>
							)}
						</Pressable>
					</Link.Trigger>
					<Link.Menu>
						{item.options.map((option, index) => (
							<Link.MenuAction
								key={option.label}
								title={option.label}
								subtitle={option.consequence}
								icon={index === item.recommended ? "star" : undefined}
								disabled={Boolean(pending) || !optionEnabled(item, index)}
								onPress={() => answer(index)}
							/>
						))}
						{issue ? (
							<Link.MenuAction
								title={t.inbox.openIssue}
								icon="arrow.up.right.square"
								onPress={() => openLink(issue.url, deviceOpeners)}
							/>
						) : null}
						<Link.MenuAction
							title={t.inbox.later}
							icon="clock"
							onPress={() => setLater(item.id)}
						/>
						<Link.MenuAction
							title={t.inbox.copyId}
							icon="doc.on.doc"
							onPress={() => void Clipboard.setStringAsync(item.displayId)}
						/>
					</Link.Menu>
				</Link>
				{action.type === "oneTap" ? (
					<View
						testID="row-actions"
						style={[styles.actions, pending && styles.dimmed]}
					>
						{action.secondary !== undefined ? (
							<SmallButton
								wrap
								label={item.options[action.secondary]?.label ?? ""}
								disabled={Boolean(pending)}
								onPress={() => answer(action.secondary ?? 0)}
							/>
						) : null}
						<SmallButton
							filled
							wrap
							label={item.options[action.primary]?.label ?? ""}
							busy={pending?.phase === "sending"}
							disabled={Boolean(pending)}
							onPress={() => answer(action.primary)}
						/>
					</View>
				) : null}
			</View>
		</ReanimatedSwipeable>
	);
}

const styles = StyleSheet.create({
	row: {
		gap: 8,
		paddingHorizontal: 16,
		paddingVertical: 12,
		borderRadius: 0,
	},
	stacked: { paddingLeft: 32 },
	dimmed: { opacity: 0.5 },
	press: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
	body: { flex: 1, gap: 2 },
	// One line: the app name truncates and the estimate drops first; the
	// chips and wait keep their width. The issue chip comes first, so it
	// stays at the largest text sizes too.
	meta: {
		flexDirection: "row",
		alignItems: "center",
		columnGap: 8,
		marginTop: 2,
		overflow: "hidden",
	},
	// A setup row has up to three more entries, so it may take a second line.
	metaWrap: { flexWrap: "wrap", rowGap: 4 },
	fixed: { flexShrink: 0 },
	// At most 60% of the line; inside, a long key truncates before the count.
	issues: { flexShrink: 0, maxWidth: "60%" },
	shrink: { flexShrink: 1, minWidth: 0 },
	app: {
		flexDirection: "row",
		alignItems: "center",
		gap: 4,
		maxWidth: 120,
		flexShrink: 1,
		minWidth: 0,
	},
	dot: { width: 6, height: 6, borderRadius: 3, flexShrink: 0 },
	// Below the text on their own line, right-aligned, with the row's full
	// width; long labels wrap onto a second line instead of truncating.
	actions: {
		flexDirection: "row",
		flexWrap: "wrap",
		justifyContent: "flex-end",
		gap: 6,
	},
	swipeAction: { justifyContent: "center" },
	swipeButton: {
		flex: 1,
		minWidth: 88,
		alignItems: "center",
		justifyContent: "center",
		paddingHorizontal: 16,
	},
	trailingActions: { flexDirection: "row" },
});
