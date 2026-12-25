import { fmt } from "@helm/core/i18n";
import { displayOrder, headMoved, isMergeOption } from "@helm/core/inbox";
import { issuesText, itemName } from "@helm/core/issue-refs";
import { acceptsNotes, LIMITS, PROMPT_OPTIONS } from "@helm/core/model";
import { canPreview } from "@helm/core/ref-preview";
import { refLink } from "@helm/core/ref-url";
import { extractVisualPreviews, leadSummary } from "@helm/core/rich-text";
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
import { type Item, prHead, type Ref } from "@helm/core/view";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	ChevronLeft,
	ChevronRight,
	ExternalLink,
	TriangleAlert,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
	AppDot,
	buttonClass,
	CardSkeleton,
	Chip,
	cx,
	Icon,
	SectionLabel,
} from "../../components/ui";
import {
	formatDate,
	formatDateTime,
	formatTime,
	formatWait,
	useNow,
} from "../../lib/format";
import { type HelmSnapshot, useHelm, useSetupProposal } from "../../lib/helm";
import { type Messages, useI18n } from "../../lib/i18n";
import { safeExternalUrl } from "../../lib/url";
import {
	BehalfBlock,
	BehalfMark,
	onBehalf,
	ReversedAnswer,
	useReversed,
} from "../answered/BehalfAnswer";
import { useAnswerQueue } from "../answering/answer-queue";
import { ConfirmCallout } from "../answering/confirm";
import { useListView } from "../inbox/filter-store";
import { isInbox, type ListSource } from "../inbox/rows";
import { Outcome, SetupCard } from "../setup/SetupCard";
import {
	DefaultFootnote,
	DefaultRunning,
	useDefaultRule,
} from "./DefaultAnswer";
import { ImageViewer, useImageViewer } from "./ImageViewer";
import { IssueRefs } from "./IssueRefs";
import { NoteHistory, SendNoteOnly } from "./ItemNotes";
import { OpenInT3 } from "./OpenInT3";
import {
	isPrompt,
	PromptBody,
	PromptChip,
	PromptClosed,
	planApprovedText,
} from "./PromptBody";
import { RefPreviewPopover } from "./RefPreviewPopover";
import { InlineText, Line, RichText } from "./rich-text";

/**
 * One item (designs/helm_final.md "Item detail"): what is asked and why you,
 * the options with their consequences (keys 1–4), a note, the links by kind,
 * and the details. Answering starts the 5 s undo and moves to the next item.
 */
export function ItemDetail({
	itemId,
	from,
}: {
	itemId: string;
	from: ListSource;
}) {
	const snapshot = useHelm();
	const { messages } = useI18n();
	if (!snapshot) return null;
	const item = snapshot.allItems.find((i) => i.id === itemId);
	if (!item) {
		return (
			<div className="grid justify-items-start gap-3 px-5 py-10 sm:px-8">
				<h1 className="m-0 text-[19px] font-semibold">
					{messages.item.notFoundTitle}
				</h1>
				<p className="m-0 text-sm text-ink-2">{messages.item.notFoundBody}</p>
				<Link to="/" className={buttonClass("secondary", "sm")}>
					{messages.item.toNow}
				</Link>
			</div>
		);
	}
	return <Detail key={item.id} item={item} snapshot={snapshot} from={from} />;
}

function backTarget(from: ListSource) {
	return from === "now"
		? ({ to: "/" } as const)
		: ({ to: "/sectie/$section", params: { section: from } } as const);
}

function Detail({
	item,
	snapshot,
	from,
}: {
	item: Item;
	snapshot: HelmSnapshot;
	from: ListSource;
}) {
	const { messages, locale } = useI18n();
	const queue = useAnswerQueue();
	const navigate = useNavigate();
	const now = useNow();
	const noteRef = useRef<HTMLTextAreaElement>(null);
	const pr = snapshot.prStatus[item.id];
	const moved = headMoved(item, pr);
	const issues = issuesText(item.refs, messages.issueRefs);
	const open = item.status === "open";
	const prompt = isPrompt(item);
	const answer = snapshot.answers.find((a) => a.itemId === item.id);
	// The item's reversal history, also after "Later beslissen" and a later
	// answer of the user's own, which has no `reverses`.
	const reversed = useReversed(
		item.id,
		!open && answer !== undefined && !onBehalf(answer),
	);
	// D1: Helm answers with the recommendation at `at`, unless the user is first.
	const defaultRule = useDefaultRule(open ? item.defaultAnswer : undefined);
	const proposal = useSetupProposal(item);
	// A setup item is approved only from its loaded, open, current change: a
	// stale proposal can still be rejected, not approved.
	const setupBlocked =
		item.kind === "setup" &&
		(proposal?.state !== "open" || proposal.stale != null);

	// Position in the list this item was opened from (K and J), in the order
	// the list shows it. It follows the list's filters and search (APP-1943);
	// an item the filters hide has no position.
	const view = useListView(snapshot, from, item.id);
	const list = displayOrder(view.rows, now, isInbox(from)).filter(
		(row) => row.type === "item",
	);
	const index = list.findIndex((row) => row.id === item.id);
	const prev = index > 0 ? list[index - 1] : undefined;
	const next = index >= 0 ? list[index + 1] : undefined;

	// After answering, go to the next item, or back to the list.
	// Not while its note is being added ("+ notitie" pauses the answer).
	const pendingHere =
		queue.pending?.itemId === item.id &&
		queue.pending.kind !== "reverse" &&
		!queue.pending.paused;
	const nextId = next?.id;
	useEffect(() => {
		if (!pendingHere) return;
		if (nextId) {
			void navigate({
				to: "/i/$itemId",
				params: { itemId: nextId },
				search: { from },
			});
		} else {
			void navigate(backTarget(from));
		}
	}, [pendingHere, nextId, navigate, from]);

	const { noteFocusFor, noteFocused } = queue;
	useEffect(() => {
		if (noteFocusFor !== item.id) return;
		noteRef.current?.focus();
		noteFocused();
	}, [noteFocusFor, noteFocused, item.id]);

	const wait = formatWait(item.createdAt, now, messages.row);
	const existing =
		item.kind === "datamodel" ? splitExistingData(item.summary) : undefined;
	const summary = existing ? existing.rest : item.summary;
	// A prompt's summary is its tool and folder, shown in its command block.
	const lead = prompt
		? undefined
		: leadSummary(summary, item.details, item.kind);
	const note = queue.note(item.id);
	// A note without an answer on its way: the answer buttons wait for it.
	const noteSending = queue.isNoteSending(item.id);
	// A plan's "Pas aan" and "Vraag terug" are the note (APP-1170).
	const needsNote = item.kind === "plan" && !note.trim();
	const previews = extractVisualPreviews(item);
	const hasPreviews =
		previews.images.length > 0 || previews.designLinks.length > 0;
	const viewer = useImageViewer(previews.images);

	return (
		// One column that never grows past the screen, and text that breaks inside a
		// long identifier rather than widen the page (APP-2002).
		<article className="mx-auto grid max-w-[760px] grid-cols-[minmax(0,1fr)] gap-6 px-4 pt-5 pb-28 [overflow-wrap:anywhere] sm:px-8">
			<nav className="flex min-w-0 items-center gap-2 text-[13px] text-ink-3">
				<Link
					{...backTarget(from)}
					data-back-link
					className="inline-flex items-center gap-1 text-ink-2 no-underline hover:text-ink xl:hidden"
				>
					<Icon icon={ArrowLeft} size={15} />
					{messages.item.back}
				</Link>
				<span aria-hidden="true" className="xl:hidden">
					·
				</span>
				<Link
					{...backTarget(from)}
					className="text-ink-2 no-underline hover:text-ink"
				>
					{from === "now"
						? messages.inbox.title
						: from === "actions"
							? messages.nav.actions
							: messages.sections[item.section]}
				</Link>
				{issues ? (
					<>
						<span aria-hidden="true">›</span>
						<span className="min-w-0 truncate font-mono text-[12px]">
							{issues}
						</span>
					</>
				) : null}
				{index >= 0 ? (
					<span className="ml-auto flex items-center gap-1">
						<span className="mr-1 tabular-nums" title={messages.item.keyHints}>
							{fmt(messages.item.position, {
								index: index + 1,
								count: list.length,
							})}
						</span>
						<StepLink
							target={prev?.id}
							from={from}
							label="K"
							icon={ChevronLeft}
						/>
						<StepLink
							target={next?.id}
							from={from}
							label="J"
							icon={ChevronRight}
						/>
					</span>
				) : null}
			</nav>

			<header className="grid gap-3">
				<div className="flex flex-wrap items-center gap-1.5">
					{item.app ? (
						<Chip>
							<AppDot app={item.app} />
						</Chip>
					) : null}
					<Chip>{messages.sections[item.section]}</Chip>
					{answer && onBehalf(answer) ? <BehalfMark answer={answer} /> : null}
					{item.kind === "datamodel" ? (
						<Chip tone="accent">{messages.item.dataModel}</Chip>
					) : null}
					{prompt ? <PromptChip item={item} /> : null}
					{item.tier ? (
						<Chip>
							{fmt(messages.item.tier, {
								tier: messages.triage.risks[item.tier].toLowerCase(),
							})}
						</Chip>
					) : null}
					{pr ? <PrChips pr={pr} moved={moved} messages={messages} /> : null}
					{item.blocksWork ? (
						<Chip tone="accent">{messages.row.blocksWork}</Chip>
					) : null}
					<span
						className={cx(
							"text-[12.5px] text-ink-3",
							wait.overdue && "text-danger",
						)}
					>
						{fmt(messages.item.waiting, { age: wait.text })}
					</span>
				</div>
				<h1 className="m-0 text-[22px] leading-7 font-semibold text-balance">
					{item.title}
				</h1>
				{item.question && (open || !prompt) ? (
					<p className="m-0 text-[16px] leading-6 text-ink">
						<InlineText text={item.question} />
					</p>
				) : null}
			</header>

			{prompt ? null : <IssueRefs item={item} snapshot={snapshot} />}

			{prompt ? <PromptClosed item={item} /> : null}
			{prompt ? <PromptBody item={item} onImage={viewer.show} /> : null}

			{moved && pr ? (
				<div
					role="alert"
					className="flex gap-2.5 rounded-[var(--radius-card)] border border-[color-mix(in_srgb,var(--danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--danger)_9%,var(--surface))] px-4 py-3 text-sm leading-6"
				>
					<Icon
						icon={TriangleAlert}
						size={17}
						className="mt-0.5 shrink-0 text-danger"
					/>
					<p className="m-0">
						<strong className="font-semibold">
							{messages.item.headMovedTitle}
						</strong>{" "}
						{withCode(messages.item.headMovedBody, "{sha}", pr.head)}
					</p>
				</div>
			) : null}

			{defaultRule ? <DefaultRunning item={item} rule={defaultRule} /> : null}

			<section className="grid gap-1.5">
				<SectionLabel>{messages.item.whyYou}</SectionLabel>
				<p
					className={cx(
						"m-0 text-sm leading-6",
						item.why ? "text-ink" : "text-ink-3",
					)}
				>
					{item.why ?? messages.item.noReason}
				</p>
			</section>

			{existing ? (
				<div className="rounded-[var(--radius-card)] border border-accent bg-accent-soft px-4 py-3 text-sm leading-6">
					<strong className="font-semibold">
						{messages.item.existingData}
					</strong>{" "}
					<Line text={existing.line} />
				</div>
			) : null}

			{lead ? (
				<RichText source={lead.text} hideImages className="gap-2 text-ink-2" />
			) : null}

			{hasPreviews ? (
				<section className="grid gap-2.5">
					<SectionLabel>{messages.item.preview}</SectionLabel>
					{previews.images.length > 0 ? (
						<div className="grid gap-3 sm:grid-cols-2">
							{previews.images.map((image) => {
								const label = image.alt || messages.item.preview;
								return (
									<figure
										key={image.url}
										className="m-0 grid overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface"
									>
										<button
											type="button"
											onClick={(event) =>
												viewer.show(image.url, event.currentTarget)
											}
											aria-label={fmt(messages.item.viewImage, { label })}
											aria-haspopup="dialog"
											className="block cursor-zoom-in bg-surface-2 p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
										>
											<img
												src={image.url}
												alt={label}
												loading="lazy"
												className="block max-h-[340px] w-full object-contain"
											/>
										</button>
										<figcaption className="flex items-center justify-between gap-2 px-3 py-2 text-[12px] text-ink-2">
											<span className="truncate">{label}</span>
											<a
												href={image.url}
												target="_blank"
												rel="noreferrer"
												title={messages.item.openOriginal}
												aria-label={messages.item.openOriginal}
												className="inline-flex shrink-0 items-center gap-1 text-accent no-underline hover:underline"
											>
												<Icon icon={ExternalLink} size={12} />
											</a>
										</figcaption>
									</figure>
								);
							})}
						</div>
					) : null}
					{previews.designLinks.length > 0 ? (
						<div className="flex flex-wrap gap-2">
							{previews.designLinks.map((link) => (
								<a
									key={link.url}
									href={safeExternalUrl(link.url)}
									target="_blank"
									rel="noreferrer"
									className={cx(
										buttonClass("secondary", "sm"),
										"inline-flex items-center gap-1.5 no-underline",
									)}
								>
									<span>{link.label || messages.refs.design}</span>
									<Icon icon={ExternalLink} size={13} />
								</a>
							))}
						</div>
					) : null}
				</section>
			) : null}

			{proposal ? <SetupCard proposal={proposal} /> : null}

			{item.details && item.kind === "hands" ? (
				<section className="grid gap-2">
					<SectionLabel>{messages.item.steps}</SectionLabel>
					<RichText source={item.details} handOff onImage={viewer.show} />
				</section>
			) : null}

			<OpenInT3
				key={item.id}
				item={item}
				factory={snapshot.settings.t3Factory}
			/>

			{open ? (
				<section className="grid gap-3" aria-label={messages.item.answer}>
					<SectionLabel>{messages.item.answer}</SectionLabel>
					{queue.confirming?.itemId === item.id ? <ConfirmCallout /> : null}
					<div className="grid gap-2">
						{item.checks ? (
							<Round
								key={`${item.id}:${item.version}`}
								itemId={item.id}
								checks={item.checks}
								disabled={
									noteSending || queue.isSending(item.id) || pendingHere
								}
								send={(checkResults) => {
									const option = item.options[overall(checkResults)];
									queue.choose({
										kind: "item",
										itemId: item.id,
										optionId: option.id,
										label: option.label,
										name: itemName(item, messages.issueRefs),
										section: item.section,
										version: item.version,
										checkResults,
									});
								}}
							/>
						) : (
							item.options.map((option, i) => {
								const recommended = option.id === item.recommended;
								const blockedApprove =
									setupBlocked && option.id === item.options[0]?.id;
								const off =
									(moved && isMergeOption(item, option)) ||
									blockedApprove ||
									(needsNote && i > 0) ||
									noteSending ||
									queue.isSending(item.id);
								return (
									<button
										key={option.id}
										type="button"
										disabled={off}
										data-option-key={i < 4 ? i + 1 : undefined}
										aria-keyshortcuts={i < 4 ? String(i + 1) : undefined}
										onClick={() =>
											queue.choose({
												kind: "item",
												itemId: item.id,
												optionId: option.id,
												label: option.label,
												name: itemName(item, messages.issueRefs),
												section: item.section,
												version: item.version,
												headSha: prHead(item),
											})
										}
										className={cx(
											"flex w-full items-start gap-3 rounded-[var(--radius-card)] border bg-surface px-4 py-3 text-left transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-surface",
											recommended && !off ? "border-accent" : "border-line",
										)}
									>
										{i < 4 ? (
											<span
												aria-hidden="true"
												className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border border-line-2 font-sans text-[12px] font-semibold text-ink-2"
											>
												{i + 1}
											</span>
										) : null}
										<span className="grid min-w-0 flex-1 gap-0.5">
											<span className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold text-ink">
												{proposal && i === 0 && queue.isSending(item.id)
													? messages.setup.applying
													: option.label}
												{recommended ? (
													<Chip tone="accent">
														{defaultRule && item.defaultAnswer?.at
															? fmt(messages.behalf.defaultAuto, {
																	time: formatTime(
																		item.defaultAnswer.at,
																		locale,
																	),
																})
															: messages.item.recommended}
													</Chip>
												) : null}
											</span>
											{option.consequence ? (
												<span className="text-[13px] leading-5 text-ink-2">
													{option.consequence}
												</span>
											) : null}
										</span>
									</button>
								);
							})
						)}
					</div>
					{item.defaultAnswer?.ignored === "noRule" ? (
						<DefaultFootnote afterMinutes={item.defaultAnswer.afterMinutes} />
					) : null}
					<label htmlFor="item-note" className="sr-only">
						{messages.item.noteLabel}
					</label>
					<textarea
						id="item-note"
						ref={noteRef}
						rows={2}
						value={note}
						onChange={(event) => queue.setNote(item.id, event.target.value)}
						placeholder={
							prompt
								? messages.prompt.notePlaceholder
								: messages.item.notePlaceholder
						}
						className="min-h-16 w-full resize-y rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-sm leading-6 text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent"
					/>
					{/* Not while an answer to this item waits, asks for a sign-in or
					    is sent: the note would leave that answer to commit later. */}
					{acceptsNotes(item) &&
					!queue.isBusy(item.id) &&
					queue.confirming?.itemId !== item.id ? (
						<SendNoteOnly
							itemId={item.id}
							text={note}
							sending={noteSending}
							onSendingChange={(on) => queue.setNoteSending(item.id, on)}
							onSent={(sent) => queue.clearNote(item.id, sent)}
						/>
					) : null}
				</section>
			) : proposal?.state === "rejected" && answer ? (
				<Outcome
					tone="neutral"
					title={messages.setup.rejectedTitle}
					body={fmt(messages.setup.rejected, {
						date: formatDate(answer.at, locale),
						time: formatTime(answer.at, locale),
					})}
				/>
			) : proposal?.state === "applied" ? null : item.kind === "plan" &&
				answer &&
				answer.choiceIndex === PROMPT_OPTIONS.plan.approve ? (
				<Outcome
					tone="ok"
					title={messages.prompt.planApprovedTitle}
					body={planApprovedText(messages, answer.at, locale)}
				/>
			) : answer && onBehalf(answer) ? (
				<BehalfBlock
					answer={answer}
					item={item.status === "answered" ? item : undefined}
				/>
			) : answer && reversed === undefined ? (
				// Its history loads on its own: wait, rather than switch from the
				// plain answer to the history card.
				<CardSkeleton label={messages.states.loading} />
			) : answer && (answer.reverses || (reversed?.length ?? 0) > 0) ? (
				<ReversedAnswer answer={answer} reversed={reversed ?? []} />
			) : answer ? (
				<p className="m-0 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3 text-sm">
					{fmt(messages.item.answeredAt, {
						choice: answer.choice,
						time: formatDateTime(answer.at, locale),
					})}
				</p>
			) : null}

			<NoteHistory itemId={item.id} />

			{prompt ? null : <Links item={item} snapshot={snapshot} />}

			{prompt ? null : (
				<details className="group rounded-[var(--radius-card)] border border-line bg-surface">
					<summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold marker:hidden">
						{messages.item.details}
					</summary>
					<div className="grid gap-3 border-t border-line px-4 py-3 text-[13px] leading-5 text-ink-2">
						{item.details && item.kind !== "hands" && !prompt ? (
							<RichText
								source={item.details}
								hideImages={previews.images.length > 0}
								onImage={viewer.show}
							/>
						) : null}
						<p className="m-0">
							{item.origin.type === "mcp"
								? fmt(messages.item.postedBy, {
										agent: item.origin.client,
										time: formatDateTime(item.createdAt, locale),
									})
								: fmt(messages.item.pulledFrom, {
										provider: messages.providers[item.origin.provider],
										time: formatDateTime(item.createdAt, locale),
									})}
						</p>
						<RouteLine item={item} snapshot={snapshot} />
					</div>
				</details>
			)}
			<ImageViewer
				images={previews.images}
				index={viewer.index}
				onIndex={viewer.setIndex}
				onClose={viewer.close}
			/>
		</article>
	);
}

function StepLink({
	target,
	from,
	label,
	icon,
}: {
	target?: string;
	from: ListSource;
	label: string;
	icon: typeof ChevronLeft;
}) {
	const className =
		"grid size-7 place-items-center rounded-[var(--radius-control)] border border-line text-ink-2 hover:bg-surface-2";
	if (!target) {
		return (
			<span aria-hidden="true" className={cx(className, "opacity-40")}>
				<Icon icon={icon} size={15} />
			</span>
		);
	}
	return (
		<Link
			to="/i/$itemId"
			params={{ itemId: target }}
			search={{ from }}
			aria-label={label}
			aria-keyshortcuts={label}
			data-step={label === "J" ? "next" : "prev"}
			className={className}
		>
			<Icon icon={icon} size={15} />
		</Link>
	);
}

function PrChips({
	pr,
	moved,
	messages,
}: {
	pr: HelmSnapshot["prStatus"][string];
	moved: boolean;
	messages: Messages;
}) {
	return (
		<>
			<Chip
				tone={
					pr.ci === "passing"
						? "ok"
						: pr.ci === "failing"
							? "danger"
							: "neutral"
				}
			>
				{pr.ci === "passing"
					? messages.item.ciPassing
					: pr.ci === "failing"
						? messages.item.ciFailing
						: messages.item.ciRunning}
			</Chip>
			{!pr.mergeable ? (
				<Chip tone="danger">{messages.item.notMergeable}</Chip>
			) : null}
			{moved ? <Chip tone="danger">{messages.item.headMoved}</Chip> : null}
		</>
	);
}

/** A message with one placeholder shown as code (a commit SHA). */
function withCode(message: string, placeholder: string, value: string) {
	const [before = "", after = ""] = message.split(placeholder);
	return (
		<>
			{before}
			<code className="font-mono text-[0.92em]">{value}</code>
			{after}
		</>
	);
}

/** "Bestaande data: …" as the first line of a data model summary. */
export function splitExistingData(
	summary: string | undefined,
): { line: string; rest: string } | undefined {
	if (!summary) return undefined;
	const [first = "", ...rest] = summary.split("\n");
	const match = first.match(/^(?:Bestaande data|Existing data):\s*(.*)$/i);
	if (!match) return undefined;
	return { line: match[1] ?? "", rest: rest.join("\n").trim() };
}

function refLabel(ref: Ref, messages: Messages): string {
	if (ref.kind === "design" && ref.externalId === "datamodel")
		return messages.refs.datamodel;
	return fmt(messages.refs[ref.kind], { id: ref.externalId });
}

/** The refs and links of an item; exported for its tests. */
export function Links({
	item,
	snapshot,
}: {
	item: Item;
	snapshot: HelmSnapshot;
}) {
	const { messages } = useI18n();
	const pr = snapshot.prStatus[item.id];
	// The Links row whose preview is open (APP-1944).
	const [previewing, setPreviewing] = useState<string | null>(null);
	const closePreview = useCallback(() => setPreviewing(null), []);
	// Issues have their own block under the question (APP-1993).
	const refs = item.refs.filter((ref) => ref.kind !== "issue");
	if (refs.length === 0 && item.links.length === 0) return null;
	return (
		<section className="grid gap-2">
			<SectionLabel>{messages.item.links}</SectionLabel>
			<ul className="m-0 grid list-none divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface p-0 [&>li:first-child>:first-child]:rounded-t-[var(--radius-card)] [&>li:last-child>:first-child]:rounded-b-[var(--radius-card)]">
				{refs.map((ref) => {
					const subline =
						ref.kind === "pr" && ref.repo
							? fmt(messages.refSubline.pr, {
									repo: ref.repo,
									sha: ref.headSha ?? "",
								})
							: (ref.state ?? ref.note);
					// A T3 thread link opens the T3 app, not a new tab (APP-1087). A
					// ref without a link it may carry is plain text (APP-1940).
					const link = refLink(ref);
					const rowKey = `${ref.kind}-${ref.externalId}`;
					// A Linear issue or GitHub PR Helm can read opens its preview
					// first; ⌘/Ctrl-, Shift- and middle-click open the tab directly.
					const preview =
						link?.opens === "web" && canPreview(ref, snapshot.connections);
					const body = (
						<>
							<span className="grid min-w-0 flex-1">
								<span className="font-medium">{refLabel(ref, messages)}</span>
								{subline ? (
									<span className="truncate text-[12.5px] text-ink-3">
										{messages.providers[ref.provider]} · {subline}
									</span>
								) : (
									<span className="text-[12.5px] text-ink-3">
										{messages.providers[ref.provider]}
									</span>
								)}
							</span>
							{ref.kind === "pr" && pr ? (
								<span className="hidden gap-1 sm:flex">
									<PrChips
										pr={pr}
										moved={headMoved(item, pr)}
										messages={messages}
									/>
								</span>
							) : null}
						</>
					);
					return (
						<li key={rowKey} className="relative">
							{link ? (
								<a
									href={link.url}
									target={link.opens === "web" ? "_blank" : undefined}
									rel="noreferrer"
									aria-haspopup={preview ? "dialog" : undefined}
									aria-expanded={preview ? previewing === rowKey : undefined}
									onClick={(event) => {
										if (
											!preview ||
											event.metaKey ||
											event.ctrlKey ||
											event.shiftKey ||
											event.altKey ||
											event.button !== 0
										)
											return;
										event.preventDefault();
										setPreviewing((open) => (open === rowKey ? null : rowKey));
									}}
									className="flex items-center gap-3 px-4 py-2.5 text-sm text-ink no-underline hover:bg-surface-2"
								>
									{body}
									<Icon
										icon={ExternalLink}
										size={14}
										className="shrink-0 text-ink-3"
									/>
								</a>
							) : (
								<div className="flex items-center gap-3 px-4 py-2.5 text-sm text-ink">
									{body}
								</div>
							)}
							{preview && previewing === rowKey ? (
								<RefPreviewPopover
									preview={{
										kind: ref.kind,
										url: link.url,
										externalId: ref.externalId,
										state: ref.state,
									}}
									onClose={closePreview}
								/>
							) : null}
						</li>
					);
				})}
				{item.links.map((link) => (
					<li key={link.url}>
						<a
							href={safeExternalUrl(link.url)}
							target="_blank"
							rel="noreferrer"
							className="flex items-center gap-3 px-4 py-2.5 text-sm text-ink no-underline hover:bg-surface-2"
						>
							<span className="grid min-w-0 flex-1">
								<span className="font-medium">{link.label}</span>
								<span className="truncate text-[12.5px] text-ink-3">
									{link.url}
								</span>
							</span>
							<Icon
								icon={ExternalLink}
								size={14}
								className="shrink-0 text-ink-3"
							/>
						</a>
					</li>
				))}
			</ul>
		</section>
	);
}

function RouteLine({ item, snapshot }: { item: Item; snapshot: HelmSnapshot }) {
	const { messages } = useI18n();
	const route = snapshot.routes.find((r) => r.section === item.section);
	if (!route || route.actions.length === 0) {
		return <p className="m-0">{messages.item.noRoute}</p>;
	}
	const actions = route.actions
		.map((action) =>
			fmt(messages.routeActions[action.type], { target: action.target ?? "" }),
		)
		.join(" · ");
	return (
		<p className="m-0">
			{fmt(messages.item.route, {
				section: messages.sections[item.section],
				actions,
			})}
		</p>
	);
}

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

	const button =
		"min-h-11 rounded-xl border border-line px-4 font-medium disabled:opacity-45";
	return (
		<>
			{!draft.length && (
				<button
					type="button"
					className={button}
					disabled={disabled}
					onClick={() => setDraft(allOk(checks))}
				>
					{t.allOk}
				</button>
			)}
			{checks.map((check, i) => (
				<fieldset
					disabled={disabled}
					key={check.id}
					className="grid gap-2 border-b border-line py-3"
				>
					<legend className="font-semibold">
						{i + 1}. {check.scenario}
					</legend>
					<span className="text-ink-2">{check.expected}</span>
					<div className="flex gap-2">
						{(["ok", "problem"] as const).map((result) => (
							<button
								type="button"
								key={result}
								className={
									button +
									" aria-pressed:border-accent aria-pressed:bg-accent-soft"
								}
								aria-pressed={draft[i]?.result === result}
								onClick={() => setDraft(change(draft, i, { result }))}
							>
								{draft[i]?.result === result ? "✓ " : ""}
								{t[result]}
							</button>
						))}
					</div>
					<textarea
						rows={1}
						className="rounded-xl border border-line bg-surface p-3"
						aria-label={`${check.scenario} ${t.checkComment}`}
						placeholder={t.checkComment}
						value={draft[i]?.comment ?? ""}
						onChange={(e) =>
							setDraft(change(draft, i, { comment: e.target.value }))
						}
					/>
				</fieldset>
			))}
			<span aria-live="polite">{progress}</span>
			<button
				type="button"
				className={`${button} bg-accent text-on-accent`}
				disabled={disabled || !rows}
				onClick={() => rows && send(rows)}
			>
				{t.sendRound}
			</button>
		</>
	);
}
