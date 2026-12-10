import { fmt } from "@helm/core/i18n";
import type { Item, ItemRef } from "@helm/core/items";
import {
	handsSteps,
	headMoved,
	optionEnabled,
	orderedRefs,
	waitLabel,
} from "@helm/core/phone-inbox";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import {
	Linking,
	Pressable,
	ScrollView,
	StyleSheet,
	TextInput,
	View,
} from "react-native";
import {
	useItem,
	useSetupProposal,
	useThreadStarts,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { Chip } from "../../../ui/chip";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { SmallButton } from "../../../ui/small-button";
import { radius, type, useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";
import { useAnswerQueue } from "../../answer/queue/answer-queue";
import { openRef } from "./open-ref";
import { markThreadOpened, useThreadOpened } from "./opened-threads";
import { PrepareInT3Card } from "./prepare-in-t3-card";
import { SetupCard } from "./setup-card";

const REF_SYMBOLS: Record<ItemRef["kind"], SymbolViewProps["name"]> = {
	issue: "smallcircle.filled.circle",
	pr: "arrow.triangle.pull",
	thread: "bubble.left.and.bubble.right",
	design: "paintpalette",
	error: "exclamationmark.triangle",
};

/** Item detail (P2, P3): everything needed to answer, then the answer. */
export function ItemDetailScreen({ id }: { id: string }) {
	const { messages: t } = useI18n();
	const colors = useColors();
	const item = useItem(id);
	if (item === undefined)
		return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
	if (item === null || item.status !== "open") {
		return (
			<View style={[styles.missing, { backgroundColor: colors.bg }]}>
				<AppText tone="text2">{t.item.notFound}</AppText>
			</View>
		);
	}
	return <ItemDetail item={item} />;
}

function ItemDetail({ item }: { item: Item }) {
	const { messages: t, locale } = useI18n();
	const colors = useColors();
	const router = useRouter();
	const now = useNow();
	const queue = useAnswerQueue();
	// The thread "Voorbereiden in T3" made, for its title in Links (APP-1099).
	const startedThread = useThreadStarts()?.starts[item.id]?.thread;
	// Its Links row is tinted until first opened on this phone.
	const startedOpened = useThreadOpened(startedThread?.id);
	const pending = queue.pendingFor(item.id);
	const proposal = useSetupProposal(item);
	// A setup item is approved only from its loaded, open, current change: a
	// stale proposal can still be rejected, not approved.
	const setupBlocked =
		item.kind === "setup" &&
		(proposal?.state !== "open" || proposal.stale !== null);
	const [note, setNote] = useState(() => queue.draftFor(item.id) ?? "");
	const [showDetails, setShowDetails] = useState(false);
	const [copied, setCopied] = useState<number | null>(null);
	const moved = headMoved(item);
	const wait = waitLabel(item.createdAt, now);
	const age = fmt(wait.unit === "h" ? t.inbox.waitHours : t.inbox.waitDays, {
		n: wait.value,
	});
	const steps = item.kind === "hands" ? handsSteps(item.details) : [];
	const prRef = item.refs.find((ref) => ref.kind === "pr");
	const time = new Date(item.createdAt).toLocaleString(locale, {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	});
	const source =
		item.origin.type === "mcp"
			? fmt(t.item.postedBy, { agent: item.origin.client, time })
			: fmt(t.item.pulledFrom, { provider: item.origin.provider, time });
	const route = item.routeActions?.length
		? fmt(t.item.route, {
				section: t.sections[item.section],
				actions: item.routeActions
					.map((kind) => t.answered.actions[kind])
					.join(", "),
			})
		: null;

	const answer = async (index: number) => {
		const started = await queue.submit(item, index, note);
		if (!started) return;
		// Opened cold from the Live Activity or a notification, there is nothing to go back to.
		if (router.canGoBack()) router.back();
		else router.replace("/");
	};

	const copy = async (index: number, value: string) => {
		await Clipboard.setStringAsync(value);
		setCopied(index);
	};

	const refLabel = (ref: ItemRef) => {
		switch (ref.kind) {
			case "issue":
				return fmt(t.item.refs.issue, { id: ref.externalId });
			case "pr":
				return fmt(t.item.refs.pr, { n: ref.externalId });
			case "thread":
				return t.item.refs.thread;
			case "design":
				return item.kind === "datamodel"
					? t.item.refs.datamodel
					: t.item.refs.design;
			case "error":
				return fmt(t.item.refs.error, { id: ref.externalId });
		}
	};
	const refExtra = (ref: ItemRef) =>
		[
			ref.provider,
			ref.kind === "pr"
				? [ref.repo, ref.headSha].filter(Boolean).join(" ")
				: ref.kind === "thread" && startedThread?.id === ref.externalId
					? startedThread.title
					: ref.state,
		]
			.filter(Boolean)
			.join(" · ");
	const prChip = item.pr?.status ? (
		<Chip
			label={t.item.prStatus[item.pr.status]}
			tone={
				item.pr.status === "passing"
					? "ok"
					: item.pr.status === "running"
						? "neutral"
						: "danger"
			}
		/>
	) : null;

	const options = item.options.map((option, index) => {
		const recommended = index === item.recommended;
		const enabled =
			optionEnabled(item, index) && !pending && !(setupBlocked && index === 0);
		return { option, index, recommended, enabled };
	});

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			keyboardDismissMode="interactive"
			keyboardShouldPersistTaps="handled"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			<View style={styles.block}>
				<AppText variant="title" accessibilityRole="header">
					{item.title}
				</AppText>
				<View style={styles.chips}>
					{item.app ? <Chip label={item.app} /> : null}
					{item.pr?.number ? <Chip label={`#${item.pr.number}`} mono /> : null}
					{prChip}
					{item.kind === "datamodel" ? (
						<Chip label={t.item.dataModel} tone="accent" />
					) : null}
					{item.tier ? (
						<Chip
							label={fmt(t.item.risk, { tier: item.tier })}
							tone={item.tier === "high" ? "danger" : "neutral"}
						/>
					) : null}
					{item.blocksWork ? (
						<Chip label={t.inbox.blocksWork} tone="accent" />
					) : null}
					{moved ? <Chip label={t.item.headMovedChip} tone="danger" /> : null}
					<Chip
						label={fmt(t.item.waits, { age })}
						tone={wait.overdue ? "danger" : "neutral"}
					/>
				</View>
			</View>

			{item.question ? (
				<AppText style={type.question} selectable>
					{item.question}
				</AppText>
			) : null}

			<View
				style={[
					styles.why,
					{ backgroundColor: colors.surface, borderColor: colors.line },
				]}
			>
				<AppText variant="footnote" tone="text2" style={styles.bold}>
					{t.item.why}
				</AppText>
				{item.why ? (
					<AppText variant="subheadline">{item.why}</AppText>
				) : (
					<AppText variant="subheadline" tone="text3">
						{t.item.noWhy}
					</AppText>
				)}
			</View>

			{item.kind === "datamodel" && item.existingData ? (
				<Banner
					symbol="cylinder.split.1x2"
					title={t.item.existingData}
					body={item.existingData}
				/>
			) : null}

			{item.summary ? <AppText tone="text2">{item.summary}</AppText> : null}

			{proposal ? <SetupCard proposal={proposal} /> : null}

			{steps.length > 0 ? (
				<GroupedSection header={t.item.steps}>
					{steps.map((step, index) => (
						<GroupedRow
							// biome-ignore lint/suspicious/noArrayIndexKey: steps can repeat a command; the position is their identity
							key={index}
							accessibilityLabel={`${index + 1}. ${step.text}`}
							title={
								<AppText selectable>
									{`${index + 1}. `}
									{step.segments.map((segment, part) => (
										<AppText
											// biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
											key={part}
											mono={segment.kind === "code"}
											tone={segment.kind === "code" ? "accentText" : "text"}
											style={segment.kind === "bold" && styles.bold}
										>
											{segment.value}
										</AppText>
									))}
								</AppText>
							}
							accessory={
								step.code ? (
									<SmallButton
										label={copied === index ? t.item.copied : t.item.copy}
										onPress={() => void copy(index, step.code ?? "")}
									/>
								) : undefined
							}
						/>
					))}
				</GroupedSection>
			) : null}

			<PrepareInT3Card key={item.id} item={item} />

			{moved ? (
				<Banner
					symbol="exclamationmark.arrow.triangle.2.circlepath"
					title={t.item.headMovedTitle}
					body={fmt(t.item.headMovedBody, {
						sha: item.pr?.currentHeadSha ?? "",
					})}
				/>
			) : null}

			<View style={styles.block}>
				<AppText variant="footnote" tone="text2" style={styles.inset}>
					{t.item.answer.toUpperCase()}
				</AppText>
				<TextInput
					value={note}
					onChangeText={setNote}
					placeholder={t.item.note}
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
				{item.kind === "hands" ? (
					<View style={styles.grid}>
						{options.map(({ option, index, recommended, enabled }) => (
							<View key={option.label} style={styles.gridCell}>
								<SmallButton
									grow
									filled={recommended}
									label={option.label}
									disabled={!enabled}
									busy={
										pending?.input.choiceIndex === index &&
										pending.phase === "sending"
									}
									onPress={() => void answer(index)}
								/>
							</View>
						))}
					</View>
				) : (
					options.map(({ option, index, recommended, enabled }) => (
						<View
							key={option.label}
							style={[
								styles.option,
								{
									backgroundColor: recommended
										? colors.selected
										: colors.surface,
									borderColor: recommended ? colors.accent : colors.line,
									opacity: enabled || pending ? 1 : 0.45,
								},
							]}
						>
							<View style={styles.optionText}>
								<View style={styles.optionTitle}>
									<AppText variant="headline">{option.label}</AppText>
									{recommended ? (
										<Chip label={t.item.recommended} tone="accent" />
									) : null}
								</View>
								{option.consequence ? (
									<AppText variant="subheadline" tone="text2">
										{option.consequence}
									</AppText>
								) : null}
							</View>
							<SmallButton
								filled={recommended}
								label={
									pending?.input.choiceIndex === index
										? proposal && index === 0
											? t.setup.applying
											: t.item.sending
										: option.label
								}
								disabled={!enabled}
								busy={
									pending?.input.choiceIndex === index &&
									pending.phase === "sending"
								}
								onPress={() => void answer(index)}
							/>
						</View>
					))
				)}
			</View>

			{orderedRefs(item).length > 0 || item.links?.length ? (
				<GroupedSection header={t.item.links}>
					{orderedRefs(item).map((ref) => (
						<GroupedRow
							key={`${ref.kind}:${ref.externalId}`}
							symbol={REF_SYMBOLS[ref.kind]}
							title={refLabel(ref)}
							subtitle={refExtra(ref)}
							accessory={ref === prRef ? prChip : undefined}
							tinted={
								!startedOpened &&
								ref.kind === "thread" &&
								ref.externalId === startedThread?.id
							}
							onPress={() => {
								if (
									ref.kind === "thread" &&
									ref.externalId === startedThread?.id
								)
									markThreadOpened(ref.externalId);
								openRef(ref, {
									openApp: (url) => Linking.openURL(url),
									openWeb: (url) => WebBrowser.openBrowserAsync(url),
								});
							}}
						/>
					))}
					{(item.links ?? []).map((link) => (
						<GroupedRow
							key={link.url}
							symbol="link"
							title={link.label}
							onPress={() => void WebBrowser.openBrowserAsync(link.url)}
						/>
					))}
				</GroupedSection>
			) : null}

			{item.details && item.kind !== "hands" ? (
				<View style={styles.block}>
					<Pressable
						accessibilityRole="button"
						accessibilityState={{ expanded: showDetails }}
						onPress={() => setShowDetails((value) => !value)}
						style={styles.disclosure}
					>
						<AppText variant="headline">{t.item.details}</AppText>
						<SymbolView
							name={showDetails ? "chevron.up" : "chevron.down"}
							size={13}
							tintColor={colors.text3}
						/>
					</Pressable>
					{showDetails ? (
						<AppText tone="text2" selectable>
							{item.details.replaceAll("**", "")}
						</AppText>
					) : null}
				</View>
			) : null}

			<AppText variant="footnote" tone="text3">
				{[source, route].filter(Boolean).join(" · ")}
			</AppText>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	content: { padding: 16, paddingBottom: 140, gap: 18 },
	missing: {
		flex: 1,
		alignItems: "center",
		justifyContent: "center",
		padding: 24,
	},
	block: { gap: 8 },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
	why: {
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 12,
		gap: 4,
	},
	bold: { fontWeight: "600" },
	inset: { paddingHorizontal: 4 },
	note: {
		borderRadius: radius.control,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 12,
		minHeight: 64,
	},
	option: {
		borderRadius: radius.card,
		borderWidth: 1,
		padding: 12,
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
	},
	optionText: { flex: 1, gap: 4 },
	optionTitle: { flexDirection: "row", alignItems: "center", gap: 8 },
	grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
	gridCell: { width: "48%", flexGrow: 1 },
	disclosure: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
		minHeight: 44,
	},
});
