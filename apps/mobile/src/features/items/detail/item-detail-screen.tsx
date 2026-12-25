import { fmt } from "@helm/core/i18n";
import type { Item, ItemRef } from "@helm/core/items";
import {
	acceptsNotes,
	isPromptKind,
	LIMITS,
	promptHeader,
} from "@helm/core/model";
import {
	headMoved,
	optionEnabled,
	orderedRefs,
	waitLabel,
	waitTemplate,
} from "@helm/core/phone-inbox";
import { canPreview } from "@helm/core/ref-preview";
import { refLink } from "@helm/core/ref-url";
import {
	extractVisualPreviews,
	type InlineSpan,
	imageIndex,
	leadSummary,
	parseInline,
	parseRichBlocks,
	type RichBlock,
	stepParts,
} from "@helm/core/rich-text";
import {
	allOk,
	type CheckResult,
	change,
	complete,
	type Draft,
	overall,
	restore,
	type TestCheck,
} from "@helm/core/test-checks";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
	Image,
	Pressable,
	ScrollView,
	StyleSheet,
	TextInput,
	View,
} from "react-native";
import {
	useConnections,
	useItem,
	useSettings,
	useSetupProposal,
} from "../../../data/helm-data";
import { useI18n } from "../../../i18n";
import { AppText } from "../../../ui/app-text";
import { Banner } from "../../../ui/banner";
import { Chip } from "../../../ui/chip";
import { deviceOpeners } from "../../../ui/device-openers";
import { GroupedRow, GroupedSection } from "../../../ui/grouped-list";
import { openLink, openRef } from "../../../ui/open-link";
import { SmallButton } from "../../../ui/small-button";
import { radius, type, useColors } from "../../../ui/theme";
import { useNow } from "../../../ui/use-now";
import { useAnswerQueue } from "../../answer/queue/answer-queue";
import {
	DefaultCallout,
	DefaultIgnored,
} from "../../behalf/default/default-callout";
import { NoteHistory } from "../components/note-history";
import { CopyValue } from "./copy-block";
import { HandsSteps } from "./hands-steps";
import { ImageViewer } from "./image-viewer";
import { IssueRefs } from "./issue-refs";
import { ItemMenu } from "./item-menu";
import { SendNoteOnly, useNoteAboveKeyboard } from "./item-notes";
import { OpenInT3Card } from "./open-in-t3-card";
import { SetupCard } from "./setup-card";

const REF_SYMBOLS: Record<ItemRef["kind"], SymbolViewProps["name"]> = {
	issue: "smallcircle.filled.circle",
	pr: "arrow.triangle.pull",
	thread: "bubble.left.and.bubble.right",
	design: "paintpalette",
	error: "exclamationmark.triangle",
};

/** A Claude Code prompt that closed because the terminal answered it first. */
function answeredInTerminal(item: Item): boolean {
	return (
		isPromptKind(item.kind) &&
		item.status !== "open" &&
		item.outcome === "answeredElsewhere"
	);
}

/** Item detail (P2, P3): everything needed to answer, then the answer. */
export function ItemDetailScreen({ id }: { id: string }) {
	const { messages: t } = useI18n();
	const colors = useColors();
	const item = useItem(id);
	if (item === undefined)
		return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
	// A closed item opens only when it is a prompt the terminal answered first.
	if (item === null || (item.status !== "open" && !answeredInTerminal(item))) {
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
	const pending = queue.pendingFor(item.id);
	const proposal = useSetupProposal(item);
	const settings = useSettings();
	const connections = useConnections();
	// A Linear issue or GitHub PR Helm can read opens its preview sheet first;
	// any other ref opens directly (APP-1944).
	const openRefOrPreview = (ref: ItemRef) => {
		if (!canPreview(ref, connections?.connections ?? []))
			return openRef(ref, deviceOpeners);
		router.push({
			pathname: "/voorbeeld",
			// useLocalSearchParams decodes every value once: encode the link
			// so a %26 in it stays %26 and not a literal &.
			params: {
				kind: ref.kind,
				url: encodeURIComponent(ref.url ?? ""),
				externalId: ref.externalId,
				...(ref.state ? { state: ref.state } : {}),
			},
		});
	};
	// A setup item is approved only from its loaded, open, current change: a
	// stale proposal can still be rejected, not approved.
	const setupBlocked =
		item.kind === "setup" &&
		(proposal?.state !== "open" || proposal.stale !== null);
	const [note, setNote] = useState(() => queue.draftFor(item.id) ?? "");
	const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
	const noteKeyboard = useNoteAboveKeyboard(scroll);
	// A note without an answer on its way: the answer buttons wait for it.
	const noteSending = queue.isNoteSending(item.id);
	// A note sent from an earlier visit to this item, still on its way when
	// this screen opened: once it is saved, its text leaves this field too.
	const sentNote = queue.sentNoteFor(item.id);
	const seenSent = useRef(sentNote?.seq);
	useEffect(() => {
		if (!sentNote || sentNote.seq === seenSent.current) return;
		seenSent.current = sentNote.seq;
		setNote((current) => (current === sentNote.text ? "" : current));
	}, [sentNote]);
	const [showDetails, setShowDetails] = useState(false);
	const [copied, setCopied] = useState<number | null>(null);
	// The image open in the viewer (APP-1836).
	const [viewing, setViewing] = useState<number | null>(null);
	const moved = headMoved(item);
	const wait = waitLabel(item.createdAt, now);
	const age = fmt(waitTemplate(wait.unit, t.inbox), { n: wait.value });
	const prompt = isPromptKind(item.kind);
	const closed = item.status !== "open";
	// A prompt's summary is its tool and folder, shown in its command block.
	const lead = prompt
		? undefined
		: leadSummary(item.summary, item.details, item.kind);
	// A plan's "Pas aan" and "Vraag terug" are the note (APP-1170).
	const needsNote = item.kind === "plan" && !note.trim();
	const previews = extractVisualPreviews(item);
	const hasPreviews =
		previews.images.length > 0 || previews.designLinks.length > 0;
	const detailBlocks =
		item.details && item.kind !== "hands" ? parseRichBlocks(item.details) : [];
	const header = promptHeader(item.summary);
	const spanNodes = (spans: InlineSpan[]) =>
		spans.map((span, idx) => {
			if (span.type === "code") {
				return (
					<AppText
						// biome-ignore lint/suspicious/noArrayIndexKey: static inline spans
						key={idx}
						inline
						mono
						tone="accentText"
					>
						{span.text}
					</AppText>
				);
			}
			if (span.type === "bold") {
				return (
					<AppText
						// biome-ignore lint/suspicious/noArrayIndexKey: static inline spans
						key={idx}
						inline
						tone="text"
						style={styles.bold}
					>
						{span.text}
					</AppText>
				);
			}
			if (span.type === "link") {
				return (
					<AppText
						// biome-ignore lint/suspicious/noArrayIndexKey: static inline spans
						key={idx}
						inline
						tone="accentText"
						style={styles.linkText}
						onPress={() => openLink(span.url, deviceOpeners)}
					>
						{span.label}
					</AppText>
				);
			}
			return span.text;
		});
	const renderSpans = (
		spans: InlineSpan[],
		tone: "text" | "text2" = "text2",
		variant: "body" | "headline" = "body",
	) => (
		<AppText tone={tone} variant={variant} selectable>
			{spanNodes(spans)}
		</AppText>
	);
	// A value over LONG_VALUE gets its own copy block where it is named (APP-1995).
	const renderLine = (
		text: string,
		tone: "text" | "text2" = "text2",
		variant: "body" | "headline" = "body",
	) => {
		const parts = stepParts(text, { keepSeparators: true });
		if (!parts.some((part) => part.type === "copy"))
			return renderSpans(parseInline(text), tone, variant);
		return (
			<View style={styles.lineParts}>
				{parts.map((part, idx) =>
					part.type === "copy" ? (
						// biome-ignore lint/suspicious/noArrayIndexKey: parts of one static line
						<CopyValue key={idx} value={part.text} />
					) : (
						// biome-ignore lint/suspicious/noArrayIndexKey: parts of one static line
						<View key={idx}>{renderSpans(part.spans, tone, variant)}</View>
					),
				)}
			</View>
		);
	};
	const renderBlock = (block: RichBlock, idx: number) => {
		if (block.type === "image") {
			if (previews.images.length > 0) return null;
			return (
				<Pressable
					key={idx}
					accessibilityRole="imagebutton"
					accessibilityLabel={fmt(t.item.viewImage, {
						label: block.alt || t.item.preview,
					})}
					onPress={() => setViewing(imageIndex(previews.images, block.url))}
					style={[
						styles.previewCard,
						{
							backgroundColor: colors.surface,
							borderColor: colors.line,
						},
					]}
				>
					<Image
						source={{ uri: block.url }}
						accessibilityLabel={block.alt || t.item.preview}
						resizeMode="contain"
						style={styles.previewImage}
					/>
				</Pressable>
			);
		}
		if (block.type === "heading") {
			return (
				<View key={idx} accessibilityRole="header">
					{renderLine(block.text, "text", "headline")}
				</View>
			);
		}
		if (block.type === "bullets") {
			return (
				<View key={idx} style={styles.bulletList}>
					{block.items.map((bullet, bIdx) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: static bullet items
						<View key={bIdx} style={styles.bulletRow}>
							<AppText tone="text2">•</AppText>
							<View style={styles.bulletBody}>
								{renderLine(bullet, "text2")}
							</View>
						</View>
					))}
				</View>
			);
		}
		if (block.type === "code") {
			// Code keeps its indentation, long lines scroll sideways (APP-1899), and it copies whole (APP-1995).
			return <CopyValue key={idx} value={block.text} />;
		}
		if (block.type === "steps") {
			return (
				<View key={idx} style={styles.bulletList}>
					{block.items.map((stepText, sIdx) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: static step items
						<View key={sIdx} style={styles.bulletRow}>
							<AppText tone="text2">{`${(block.start ?? 1) + sIdx}.`}</AppText>
							<View style={styles.bulletBody}>
								{renderLine(stepText, "text2")}
							</View>
						</View>
					))}
				</View>
			);
		}
		return <View key={idx}>{renderLine(block.text, "text2")}</View>;
	};
	const prRef = item.refs.find((ref) => ref.kind === "pr");
	// Issues have their own section under the question (APP-1993).
	const linkRefs = orderedRefs(item).filter((ref) => ref.kind !== "issue");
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

	const answer = async (index: number, results?: CheckResult[]) => {
		const started = await queue.submit(item, index, note, results);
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
			optionEnabled(item, index) &&
			!pending &&
			!noteSending &&
			!(setupBlocked && index === 0) &&
			!(needsNote && index > 0);
		return { option, index, recommended, enabled };
	});

	return (
		<ScrollView
			ref={scroll}
			contentInsetAdjustmentBehavior="automatic"
			automaticallyAdjustKeyboardInsets
			keyboardDismissMode="interactive"
			keyboardShouldPersistTaps="handled"
			style={{ backgroundColor: colors.bg }}
			contentContainerStyle={styles.content}
		>
			{/* The header's ••• menu: Melden (APP-1834). */}
			<ItemMenu itemId={item.id} />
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
					{prompt ? (
						<Chip
							label={
								item.kind === "plan"
									? t.prompt.plan.kindChip
									: t.prompt.permission.kindChip
							}
						/>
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
					{closed ? null : (
						<Chip
							label={fmt(t.item.waits, { age })}
							tone={wait.overdue ? "danger" : "neutral"}
						/>
					)}
				</View>
			</View>

			{closed ? (
				<Banner
					symbol="apple.terminal"
					tone="neutral"
					title={t.prompt.answeredInTerminalTitle}
					body={fmt(t.prompt.answeredInTerminal, {
						time: new Date(item.closedAt ?? item.createdAt).toLocaleTimeString(
							locale,
							{ hour: "2-digit", minute: "2-digit" },
						),
					})}
				/>
			) : null}

			{item.question && !closed ? (
				// Inline code, bold and links read as on web, without backticks (APP-2013).
				<AppText style={type.question} selectable>
					{spanNodes(parseInline(item.question))}
				</AppText>
			) : null}

			{prompt ? null : <IssueRefs item={item} onOpen={openRefOrPreview} />}

			{item.kind === "permission" ? (
				<View
					style={[
						styles.command,
						{ backgroundColor: colors.surface, borderColor: colors.line },
					]}
				>
					<View
						style={[
							styles.commandHeader,
							{ backgroundColor: colors.surface2, borderColor: colors.line },
						]}
					>
						<AppText variant="footnote" tone="text2" style={styles.bold}>
							{header.tool}
						</AppText>
						<SmallButton
							label={copied === -1 ? t.item.copied : t.item.copy}
							onPress={() => void copy(-1, item.details ?? "")}
						/>
					</View>
					<AppText mono selectable style={styles.commandText}>
						{item.details}
					</AppText>
					{header.folder ? (
						<AppText
							variant="footnote"
							tone="text3"
							style={[styles.commandFooter, { borderColor: colors.line }]}
						>
							{`${t.prompt.folder}: ${header.folder}`}
						</AppText>
					) : null}
				</View>
			) : null}

			{item.kind === "plan" ? (
				<View
					style={[
						styles.command,
						styles.plan,
						{ backgroundColor: colors.surface, borderColor: colors.line },
					]}
				>
					{detailBlocks.map(renderBlock)}
				</View>
			) : null}

			{closed ? null : <DefaultCallout item={item} />}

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
				<Banner symbol="cylinder.split.1x2" title={t.item.existingData}>
					<View style={styles.bannerLine}>
						{renderLine(item.existingData, "text")}
					</View>
				</Banner>
			) : null}

			{lead ? (
				<View style={styles.block}>
					{parseRichBlocks(lead.text)
						.filter((block) => block.type !== "image")
						.map(renderBlock)}
				</View>
			) : null}

			{hasPreviews ? (
				<View style={styles.block}>
					<AppText variant="footnote" tone="text2" style={styles.inset}>
						{t.item.preview.toUpperCase()}
					</AppText>
					{previews.images.map((image) => {
						const label = image.alt || t.item.preview;
						return (
							<Pressable
								key={image.url}
								accessibilityRole="imagebutton"
								accessibilityLabel={fmt(t.item.viewImage, { label })}
								onPress={() =>
									setViewing(imageIndex(previews.images, image.url))
								}
								style={[
									styles.previewCard,
									{ backgroundColor: colors.surface, borderColor: colors.line },
								]}
							>
								<Image
									source={{ uri: image.url }}
									accessibilityLabel={label}
									resizeMode="contain"
									style={styles.previewImage}
								/>
								<View style={styles.previewCaption}>
									<AppText variant="footnote" tone="text2" numberOfLines={1}>
										{label}
									</AppText>
								</View>
							</Pressable>
						);
					})}
					{previews.designLinks.length > 0 ? (
						<GroupedSection>
							{previews.designLinks.map((link) => (
								<GroupedRow
									key={link.url}
									symbol="paintpalette"
									title={link.label || t.item.refs.design}
									subtitle={t.item.openPreview}
									onPress={() => openLink(link.url, deviceOpeners)}
								/>
							))}
						</GroupedSection>
					) : null}
				</View>
			) : null}

			{proposal ? <SetupCard proposal={proposal} /> : null}

			{item.kind === "hands" && item.details ? (
				<HandsSteps details={item.details} />
			) : null}

			{/* Waits for the settings: a factory account never gets the generic prompt. */}
			{settings ? (
				<OpenInT3Card key={item.id} item={item} factory={settings.t3Factory} />
			) : null}

			{moved ? (
				<Banner
					symbol="exclamationmark.arrow.triangle.2.circlepath"
					title={t.item.headMovedTitle}
					body={fmt(t.item.headMovedBody, {
						sha: item.pr?.currentHeadSha ?? "",
					})}
				/>
			) : null}

			{closed ? null : (
				<View style={styles.block}>
					<AppText variant="footnote" tone="text2" style={styles.inset}>
						{t.item.answer.toUpperCase()}
					</AppText>
					<View ref={noteKeyboard.block} style={styles.block}>
						<TextInput
							{...noteKeyboard.input}
							value={note}
							onChangeText={setNote}
							placeholder={prompt ? t.prompt.notePlaceholder : t.item.note}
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
						{/* Not while an answer to this item waits or is sent: its
					    note already travels with that answer. */}
						{acceptsNotes(item) && !pending ? (
							<SendNoteOnly
								itemId={item.id}
								text={note}
								sending={noteSending}
								onSendingChange={(on) => queue.setNoteSending(item.id, on)}
								onSent={(sent) => {
									setNote((current) => (current === sent ? "" : current));
									// The kept draft went out: it must not come back or ride
									// along with a later answer.
									queue.clearDraft(item.id, sent);
								}}
								onFailed={(sent) => queue.keepDraft(item.id, sent)}
							/>
						) : null}
					</View>
					{item.checks ? (
						<Round
							key={`${item.id}:${item.version}`}
							itemId={item.id}
							checks={item.checks}
							disabled={noteSending || !!pending}
							send={(rows) => void answer(overall(rows), rows)}
						/>
					) : item.kind === "hands" ? (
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
			)}

			{closed ? null : <DefaultIgnored item={item} />}

			{needsNote && !closed ? (
				<AppText variant="footnote" tone="text3" style={styles.inset}>
					{t.prompt.plan.needNote}
				</AppText>
			) : null}

			<NoteHistory itemId={item.id} />

			{!prompt && (linkRefs.length > 0 || item.links?.length) ? (
				<GroupedSection header={t.item.links}>
					{linkRefs.map((ref) => (
						<GroupedRow
							key={`${ref.kind}:${ref.externalId}`}
							symbol={REF_SYMBOLS[ref.kind]}
							symbolTint={refLink(ref) ? undefined : colors.text3}
							title={refLabel(ref)}
							subtitle={refExtra(ref)}
							accessory={ref === prRef ? prChip : undefined}
							onPress={refLink(ref) ? () => openRefOrPreview(ref) : undefined}
						/>
					))}
					{(item.links ?? []).map((link) => (
						<GroupedRow
							key={link.url}
							symbol="link"
							title={link.label}
							onPress={() => openLink(link.url, deviceOpeners)}
						/>
					))}
				</GroupedSection>
			) : null}

			{item.details && item.kind !== "hands" && !prompt ? (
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
						<View style={styles.detailBlocks}>
							{detailBlocks.map(renderBlock)}
						</View>
					) : null}
				</View>
			) : null}

			<AppText variant="footnote" tone="text3">
				{[source, route].filter(Boolean).join(" · ")}
			</AppText>
			<ImageViewer
				images={previews.images}
				index={viewing}
				onClose={() => setViewing(null)}
			/>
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
		// A long note scrolls inside the field (APP-2162): field and send row
		// then fit above the keyboard, also on an iPhone SE, and the caret
		// stays in sight.
		maxHeight: 200,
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
	linkText: { textDecorationLine: "underline" },
	previewCard: {
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	previewImage: { width: "100%", height: 220 },
	previewCaption: { paddingHorizontal: 12, paddingVertical: 8 },
	detailBlocks: { gap: 10 },
	bulletList: { gap: 6 },
	lineParts: { gap: 8 },
	bannerLine: { flex: 1 },
	bulletRow: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
	bulletBody: { flex: 1 },
	command: {
		borderRadius: radius.card,
		borderWidth: StyleSheet.hairlineWidth,
		overflow: "hidden",
	},
	commandHeader: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		paddingLeft: 12,
		paddingRight: 4,
		paddingVertical: 4,
		borderBottomWidth: StyleSheet.hairlineWidth,
	},
	commandText: { padding: 12 },
	commandFooter: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderTopWidth: StyleSheet.hairlineWidth,
	},
	plan: { padding: 12, gap: 10 },
});

function Round({
	itemId,
	checks,
	disabled,
	send,
}: {
	itemId: string;
	checks: TestCheck[];
	disabled: boolean;
	send: (rows: CheckResult[]) => void;
}) {
	const {
		messages: { item: t },
	} = useI18n();
	const { roundDrafts } = useAnswerQueue();
	const [draft, update] = useState<Draft>(() =>
		restore(roundDrafts.get(itemId), checks),
	);
	function setDraft(next: Draft) {
		roundDrafts.set(itemId, { checks, draft: next });
		update(next);
	}
	const tooLong =
		draft.reduce((sum, row) => sum + (row.comment?.trim().length ?? 0), 0) >
		LIMITS.comment;
	const rows = tooLong ? undefined : complete(checks, draft);
	const done = draft.filter((row) => row?.result).length;
	const progress = tooLong
		? fmt(t.tooLongChecks, { limit: LIMITS.comment })
		: fmt(t.progress, { done, total: checks.length });

	const colors = useColors();
	return (
		<View style={styles.block}>
			{!draft.length && (
				<SmallButton
					label={t.allOk}
					disabled={disabled}
					onPress={() => setDraft(allOk(checks))}
				/>
			)}
			{checks.map((check, i) => (
				<View key={check.id} style={styles.block}>
					<AppText variant="headline">
						{i + 1}. {check.scenario}
					</AppText>
					<AppText tone="text2">{check.expected}</AppText>
					<View style={styles.grid}>
						{(["ok", "problem"] as const).map((result) => (
							<SmallButton
								grow
								key={result}
								disabled={disabled}
								label={(draft[i]?.result === result ? "✓ " : "") + t[result]}
								filled={draft[i]?.result === result}
								onPress={() => setDraft(change(draft, i, { result }))}
							/>
						))}
					</View>
					<TextInput
						editable={!disabled}
						accessibilityLabel={`${check.scenario} ${t.checkComment}`}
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
						placeholderTextColor={colors.text2}
						placeholder={t.checkComment}
						value={draft[i]?.comment ?? ""}
						onChangeText={(comment) => setDraft(change(draft, i, { comment }))}
					/>
				</View>
			))}
			<AppText>{progress}</AppText>
			<SmallButton
				filled
				label={t.sendRound}
				disabled={disabled || !rows}
				onPress={() => rows && send(rows)}
			/>
		</View>
	);
}
