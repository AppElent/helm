import { canReverse } from "@helm/core/behalf";
import { errorMessage } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import { answerState, groupAnswersByDay } from "@helm/core/inbox";
import { answerMeta, issuesText } from "@helm/core/issue-refs";
import { writesFieldsDirectly } from "@helm/core/sections";
import type { Answer, Item, SectionKey } from "@helm/core/view";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, CircleAlert, Clock } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
	Button,
	CardSkeleton,
	Chip,
	cx,
	Icon,
	RowSkeleton,
	SECTION_ICONS,
	SectionLabel,
	SectionTile,
} from "../../components/ui";
import {
	formatDate,
	formatDateTime,
	formatTime,
	useNow,
} from "../../lib/format";
import {
	type HelmSnapshot,
	useHelm,
	useHelmApi,
	useItemNotes,
} from "../../lib/helm";
import type { BehalfAnswer } from "../../lib/helm/api";
import { useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";
import { NoteHistory } from "../item/ItemNotes";
import {
	BehalfBlock,
	BehalfMark,
	onBehalf,
	ReversedAnswer,
	useReversed,
} from "./BehalfAnswer";
import {
	behalfAgent,
	defaultWaitMs,
	durationText,
	reverseLeftText,
} from "./behalf";

/**
 * Beantwoord (designs/helm_final.md "Beantwoord", B1 and B2): your answers,
 * newest first by day, and per answer what Helm did with it. A failed
 * delivery can be sent again; an answer can reopen its item.
 */
type Mode = "all" | "behalf" | "failed";

export function Answered({
	section,
	failed,
	behalf,
	a,
}: {
	section?: SectionKey;
	failed?: boolean;
	/** "Namens jou" (APP-1623): only answers given on your behalf. */
	behalf?: boolean;
	a?: string;
}) {
	const snapshot = useHelm();
	const api = useHelmApi();
	const { messages } = useI18n();
	const now = useNow();
	const [behalfAnswers, setBehalfAnswers] = useState<Answer[] | null>();
	useEffect(() => api.watchBehalfAnswered(setBehalfAnswers), [api]);
	const mode: Mode = behalf ? "behalf" : failed ? "failed" : "all";
	const inSection = (answer: Pick<Answer, "item">) =>
		!section || answer.item.section === section;
	const all = (snapshot?.answers ?? []).filter(inSection);
	const lists: Record<Mode, Answer[]> = {
		all,
		failed: all.filter((answer) => answerState(answer) === "failed"),
		behalf: (behalfAnswers ?? []).filter(
			(answer) => inSection(answer) && onBehalf(answer),
		),
	};
	const answers = lists[mode];
	const reversed =
		mode === "behalf"
			? (snapshot?.behalf ?? []).filter(
					(row) => row.answer.reversed && inSection(row.answer),
				)
			: [];
	const listed = [...(snapshot?.answers ?? []), ...(behalfAnswers ?? [])].find(
		(answer) => answer.id === a,
	);
	// A Teruggedraaid row's replacement past both pages: its item loads it
	// with its deliveries, so a failed callback keeps Resend and Reopen.
	const pastPages =
		listed || !a || behalfAnswers === undefined
			? undefined
			: snapshot?.behalf.find((row) => row.replacement?.id === a)?.item.id;
	const itemAnswer = useItemAnswer(pastPages);
	const selected = listed ?? (itemAnswer?.id === a ? itemAnswer : undefined);
	const loading =
		!snapshot || (mode === "behalf" && behalfAnswers === undefined);
	// Only the detail pane waits for it: the list keeps its rows and scroll.
	const detailLoading = pastPages !== undefined && itemAnswer === undefined;
	const opened = selected !== undefined || detailLoading;

	const list = (
		<div className="pb-24">
			<header className="grid gap-3 px-4 pt-6 pb-4 sm:px-5">
				<h1 className="m-0 text-[22px] leading-7 font-semibold">
					{messages.answered.title}
				</h1>
				<div className="flex flex-wrap items-center gap-2">
					<nav
						aria-label={messages.answered.title}
						className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-lg bg-surface-2 p-0.5"
					>
						<ModeLink mode="all" current={mode} count={lists.all.length}>
							{messages.behalf.all}
						</ModeLink>
						<ModeLink
							mode="behalf"
							current={mode}
							count={behalfAnswers ? lists.behalf.length : undefined}
						>
							{messages.behalf.filter}
						</ModeLink>
						<ModeLink mode="failed" current={mode} count={lists.failed.length}>
							{messages.answered.states.failed}
						</ModeLink>
					</nav>
					{section ? (
						<Chip tone="accent">
							{fmt(messages.answered.filteredBy, {
								section: messages.sections[section],
							})}
						</Chip>
					) : null}
					{section ? (
						<Link
							to="/beantwoord"
							search={{}}
							className="inline-flex min-h-7 items-center px-1 text-[12.5px] font-medium text-accent-text no-underline hover:underline"
						>
							{messages.answered.clearFilter}
						</Link>
					) : null}
				</div>
			</header>
			{loading ? (
				<RowSkeleton label={messages.states.loading} />
			) : answers.length === 0 && reversed.length === 0 ? (
				<p className="m-0 px-5 py-10 text-center text-sm text-ink-2">
					{section
						? fmt(messages.answered.emptyFiltered, {
								section: messages.sections[section],
							})
						: messages.answered.empty}
				</p>
			) : (
				<>
					{groupAnswersByDay(answers, now).map((group) => (
						<DayGroup
							key={String(group.day)}
							day={group.day}
							answers={group.answers}
							selectedId={a}
							snapshot={snapshot}
							behalf={mode === "behalf"}
							now={now}
						/>
					))}
					{reversed.length > 0 ? <ReversedGroup rows={reversed} /> : null}
					{mode === "behalf" ? (
						<p className="m-0 px-4 pt-4 text-[12.5px] leading-5 text-ink-3 sm:px-5">
							{messages.behalf.listFoot}
						</p>
					) : null}
				</>
			)}
		</div>
	);

	return (
		<div className="xl:grid xl:h-svh xl:grid-cols-[492px_minmax(0,1fr)]">
			<div
				className={cx(
					"min-w-0 xl:overflow-y-auto xl:border-r xl:border-line",
					opened && "hidden xl:block",
				)}
			>
				{list}
			</div>
			<div
				className={cx(
					"min-w-0 xl:overflow-y-auto",
					!opened && "hidden xl:block",
				)}
			>
				{selected ? (
					<AnswerDetail key={selected.id} answer={selected} />
				) : detailLoading ? (
					<div className="mx-auto grid max-w-[760px] gap-6 px-4 pt-5 pb-28 sm:px-8">
						<CardSkeleton lines={3} label={messages.states.loading} />
					</div>
				) : (
					<div className="grid h-full min-h-60 place-items-center px-8 text-center text-sm text-ink-3">
						{messages.item.pickOne}
					</div>
				)}
			</div>
		</div>
	);
}

/** One segment of "Alles · Namens jou · Niet aangekomen", kept in the URL. */
function ModeLink({
	mode,
	current,
	count,
	children,
}: {
	mode: Mode;
	current: Mode;
	count?: number;
	children: ReactNode;
}) {
	const on = mode === current;
	return (
		<Link
			to="/beantwoord"
			search={(prev) => ({
				...prev,
				behalf: mode === "behalf" ? true : undefined,
				failed: mode === "failed" ? true : undefined,
				a: undefined,
			})}
			aria-current={on ? "true" : undefined}
			className={cx(
				"inline-flex min-h-7 items-center rounded-md px-2.5 text-[12.5px] font-semibold whitespace-nowrap no-underline focus-visible:outline-2 focus-visible:outline-accent",
				on ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink",
			)}
		>
			{children}
			{count !== undefined ? (
				<small className="ml-1 font-medium text-ink-3 tabular-nums">
					{count}
				</small>
			) : null}
		</Link>
	);
}

const ROW_LINK =
	"text-[14.5px] leading-5 font-medium text-ink no-underline outline-none after:absolute after:inset-0";

/**
 * An item's current answer with its deliveries; undefined while loading.
 * Only the running subscription's result counts: Reopen and Resend find the
 * answer only while it is watched.
 */
function useItemAnswer(itemId: string | undefined) {
	const api = useHelmApi();
	const [answer, setAnswer] = useState<{
		itemId: string;
		answer: Answer | null;
	}>();
	useEffect(() => {
		if (!itemId) return;
		const stop = api.watchItemAnswer(itemId, (next) =>
			setAnswer({ itemId, answer: next }),
		);
		return () => {
			stop();
			setAnswer(undefined);
		};
	}, [api, itemId]);
	return answer && answer.itemId === itemId ? answer.answer : undefined;
}

/** "Teruggedraaid": the old choice struck through, and what replaced it. */
export function ReversedGroup({ rows }: { rows: BehalfAnswer[] }) {
	const { messages, locale } = useI18n();
	const copy = messages.behalf;
	return (
		<section aria-label={copy.reversedGroup}>
			<SectionLabel
				aside={rows.length}
				className="border-b border-line px-4 pt-4 pb-2 sm:px-5"
			>
				{copy.reversedGroup}
			</SectionLabel>
			<ul className="m-0 list-none p-0">
				{rows.map(({ answer, item, replacement }) => (
					<li
						key={answer.id}
						className="relative flex gap-3 border-b border-line px-4 py-3.5 hover:bg-surface-2/60 sm:px-5"
					>
						<SectionTile icon={SECTION_ICONS[item.section]} />
						<div className="grid min-w-0 flex-1 gap-1">
							{/* What replaced it opens as an answer (its item may be past
							    Beantwoord's page); one back in Nu opens the open item. */}
							{replacement ? (
								<Link
									to="/beantwoord"
									search={(prev) => ({ ...prev, a: replacement.id })}
									data-row-link
									className={ROW_LINK}
								>
									{item.title}
								</Link>
							) : (
								<Link
									to="/i/$itemId"
									params={{ itemId: item.id }}
									search={{ from: item.section }}
									data-row-link
									className={ROW_LINK}
								>
									{item.title}
								</Link>
							)}
							<span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-3">
								<s>{answer.choice}</s>
								<span aria-hidden="true">·</span>
								<span>
									{replacement
										? fmt(copy.youChose, { answer: replacement.choice })
										: copy.backInNow}
								</span>
								<span aria-hidden="true">·</span>
								<span>{formatTime(answer.at, locale)}</span>
							</span>
						</div>
						<span className="shrink-0 self-center">
							<Chip tone="danger">{copy.reversedChip}</Chip>
						</span>
					</li>
				))}
			</ul>
		</section>
	);
}

/** The item an answer belongs to, when the app holds it. */
function itemOf(
	snapshot: HelmSnapshot | undefined,
	answer: Pick<Answer, "itemId">,
): Item | undefined {
	return (
		snapshot?.allItems.find((item) => item.id === answer.itemId) ??
		snapshot?.behalf.find((row) => row.item.id === answer.itemId)?.item
	);
}

function DayGroup({
	day,
	answers,
	selectedId,
	snapshot,
	behalf,
	now,
}: {
	day: "today" | "yesterday" | number;
	answers: Answer[];
	selectedId?: string;
	snapshot: HelmSnapshot | undefined;
	behalf: boolean;
	now: number;
}) {
	const { messages, locale } = useI18n();
	const label =
		day === "today"
			? messages.answered.today
			: day === "yesterday"
				? messages.answered.yesterday
				: formatDate(day, locale);
	return (
		<section aria-label={label}>
			<SectionLabel
				aside={answers.length}
				className="border-b border-line px-4 pt-4 pb-2 sm:px-5"
			>
				{label}
			</SectionLabel>
			<ul className="m-0 list-none p-0">
				{answers.map((answer) => (
					<AnswerRow
						key={answer.id}
						answer={answer}
						item={itemOf(snapshot, answer)}
						selected={answer.id === selectedId}
						timeLeft={
							behalf && canReverse(answer, now)
								? fmt(messages.behalf.timeLeft, {
										time: reverseLeftText(answer, now, messages.row),
									})
								: undefined
						}
					/>
				))}
			</ul>
		</section>
	);
}

const STATE_TONE = {
	done: "ok",
	pending: "neutral",
	failed: "danger",
} as const;
const STATE_ICON = {
	done: Check,
	pending: Clock,
	failed: CircleAlert,
} as const;

function AnswerRow({
	answer,
	item,
	selected,
	timeLeft,
}: {
	answer: Answer;
	item?: Item;
	selected: boolean;
	/** "nog 23u" in the "Namens jou" list while the answer can be reversed. */
	timeLeft?: string;
}) {
	const { messages, locale } = useI18n();
	const state = answerState(answer);
	return (
		<li
			className={cx(
				"relative flex gap-3 border-b border-line px-4 py-3.5 hover:bg-surface-2/60 sm:px-5",
				selected && "bg-selected",
			)}
		>
			<SectionTile icon={SECTION_ICONS[answer.item.section]} />
			<div className="grid min-w-0 flex-1 gap-1">
				<Link
					to="/beantwoord"
					search={(prev) => ({ ...prev, a: answer.id })}
					data-row-link
					aria-current={selected ? "page" : undefined}
					className="text-[14.5px] leading-5 font-medium text-ink no-underline outline-none after:absolute after:inset-0"
				>
					{answer.item.title}
				</Link>
				<span className="text-[12.5px] text-ink-3">
					{onBehalf(answer) ? (
						<>
							{answer.via === "default"
								? fmt(messages.behalf.markDefault, {
										wait: durationText(
											item ? defaultWaitMs(answer, item) : 0,
											messages.row,
										),
									})
								: fmt(messages.delegationWeb.markAgent, {
										agent: behalfAgent(answer, messages),
									})}{" "}
							·{" "}
						</>
					) : null}
					{answerMeta(
						{
							choice: answer.choice,
							time: formatTime(answer.at, locale),
							refs: answer.item.refs,
						},
						{
							withIssues: messages.answered.rowMeta,
							withoutIssues: messages.answered.rowMetaNoIssue,
						},
						messages.issueRefs,
					)}
				</span>
			</div>
			<span className="shrink-0 self-center">
				{timeLeft ? (
					<span className="text-[12.5px] text-ink-2 tabular-nums">
						{timeLeft}
					</span>
				) : (
					<Chip tone={STATE_TONE[state]}>
						<Icon icon={STATE_ICON[state]} size={12} />
						{messages.answered.states[state]}
					</Chip>
				)}
			</span>
		</li>
	);
}

function AnswerDetail({ answer }: { answer: Answer }) {
	const { messages, locale } = useI18n();
	const api = useHelmApi();
	const snapshot = useHelm();
	const item = itemOf(snapshot, answer);
	// Also after "Later beslissen" and a later answer of the user's own.
	const reversed = useReversed(answer.itemId, !onBehalf(answer));
	// Read alongside the history, so both land before the body shows.
	const notes = useItemNotes(answer.itemId);
	const queue = useAnswerQueue();
	const navigate = useNavigate();
	const [busy, setBusy] = useState(false);
	const state = answerState(answer);
	const issues = issuesText(answer.item.refs, messages.issueRefs);

	const run = async (
		action: () => Promise<void>,
		done: string,
		after?: () => void,
	) => {
		setBusy(true);
		try {
			await action();
			queue.notify(done);
			after?.();
		} catch (caught) {
			queue.notify(
				errorMessage(messages, caught, messages.answered.actionFailed),
			);
		} finally {
			setBusy(false);
		}
	};

	return (
		<article className="mx-auto grid max-w-[760px] gap-6 px-4 pt-5 pb-28 sm:px-8">
			<nav className="flex items-center gap-2 text-[13px] text-ink-3">
				<Link
					to="/beantwoord"
					search={(prev) => ({ ...prev, a: undefined })}
					data-back-link
					className="inline-flex items-center gap-1 text-ink-2 no-underline hover:text-ink xl:hidden"
				>
					<Icon icon={ArrowLeft} size={15} />
					{messages.item.back}
				</Link>
				<span aria-hidden="true" className="xl:hidden">
					·
				</span>
				<span>{messages.sections[answer.item.section]}</span>
				{issues ? (
					<>
						<span aria-hidden="true">›</span>
						<span className="font-mono text-[12px]">{issues}</span>
					</>
				) : null}
			</nav>
			<header className="grid gap-2">
				<div className="flex flex-wrap items-center gap-1.5">
					<Chip tone={STATE_TONE[state]}>
						{messages.answered.states[state]}
					</Chip>
					{onBehalf(answer) ? <BehalfMark answer={answer} /> : null}
					{answer.item.app ? <Chip>{answer.item.app}</Chip> : null}
				</div>
				<h1 className="m-0 text-[22px] leading-7 font-semibold text-balance">
					{answer.item.title}
				</h1>
			</header>
			{notes === undefined || (!onBehalf(answer) && reversed === undefined) ? (
				// Its history and notes load on their own: hold the whole body, so
				// neither the answer card nor what Helm did below it moves when
				// they land.
				<CardSkeleton lines={6} label={messages.states.loading} />
			) : (
				<>
					{onBehalf(answer) ? (
						<BehalfBlock
							answer={answer}
							item={item?.status === "answered" ? item : undefined}
						/>
					) : reversed && (answer.reverses || reversed.length > 0) ? (
						<ReversedAnswer answer={answer} reversed={reversed} />
					) : (
						<section className="grid gap-2">
							<SectionLabel>{messages.answered.yourAnswer}</SectionLabel>
							<div className="grid gap-1 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3">
								<span className="text-[15px] font-semibold">
									{answer.choice}
								</span>
								{answer.checkResults?.map((r) => (
									<div
										key={r.id}
										className="grid gap-1 border-t border-line py-3"
									>
										<strong>{r.scenario}</strong>
										<span className="text-ink-2">{r.expected}</span>
										<b>{messages.item[r.result]}</b>
										{r.comment && (
											<span className="whitespace-pre-wrap">{r.comment}</span>
										)}
									</div>
								))}
								{answer.note ? (
									<p className="m-0 text-sm leading-6 text-ink-2">
										{answer.note}
									</p>
								) : null}
								<span className="text-[12.5px] text-ink-3">
									{formatDateTime(answer.at, locale)}
									{answer.headSha ? (
										<>
											{" · "}
											<code className="font-mono">{answer.headSha}</code>
										</>
									) : null}
								</span>
							</div>
						</section>
					)}
					{/* The notes sent before the answer stay part of its history. */}
					<NoteHistory itemId={answer.itemId} notes={notes} />
					<section className="grid gap-2">
						<SectionLabel>
							{fmt(messages.answered.whatHelmDid, {
								section: messages.sections[answer.item.section],
							})}
						</SectionLabel>
						<ul className="m-0 grid list-none divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface p-0">
							{answer.deliveries.length === 0 &&
							writesFieldsDirectly(answer.item.section) ? (
								<li className="px-4 py-3 text-sm text-ink-2">
									{messages.answered.fieldsDirect}
								</li>
							) : answer.deliveries.length === 0 && !answer.pulledViaMcpAt ? (
								<li className="px-4 py-3 text-sm text-ink-2">
									{messages.answered.noDeliveries}
								</li>
							) : null}
							{answer.deliveries.map((delivery) => (
								<li
									key={delivery.id}
									className="flex items-start gap-3 px-4 py-3 text-sm"
								>
									<Icon
										icon={STATE_ICON[delivery.state]}
										size={16}
										className={cx(
											"mt-0.5 shrink-0",
											delivery.state === "done"
												? "text-ok"
												: delivery.state === "failed"
													? "text-danger"
													: "text-ink-3",
										)}
									/>
									<span className="grid min-w-0 flex-1 gap-0.5">
										<span className="font-medium">
											{fmt(messages.routeActions[delivery.action], {
												target: delivery.target,
											})}
										</span>
										<span
											className={cx(
												"text-[12.5px]",
												delivery.state === "failed"
													? "text-danger"
													: "text-ink-3",
											)}
										>
											{[
												messages.answered.states[delivery.state],
												delivery.result ?? delivery.lastError,
												formatTime(delivery.at, locale),
											]
												.filter(Boolean)
												.join(" · ")}
										</span>
									</span>
								</li>
							))}
							{answer.pulledViaMcpAt ? (
								<li className="flex items-start gap-3 px-4 py-3 text-sm">
									<Icon
										icon={Check}
										size={16}
										className="mt-0.5 shrink-0 text-ok"
									/>
									<span className="grid gap-0.5">
										<span className="font-medium">
											{messages.answered.pulledViaMcp}
										</span>
										<span className="text-[12.5px] text-ink-3">
											{formatDateTime(answer.pulledViaMcpAt, locale)}
										</span>
									</span>
								</li>
							) : null}
						</ul>
					</section>
					<div className="flex flex-wrap gap-2">
						{state === "failed" ? (
							<Button
								variant="primary"
								disabled={busy}
								onClick={() =>
									void run(
										() => api.resend(answer.id),
										messages.answered.resent,
									)
								}
							>
								{messages.answered.resend}
							</Button>
						) : null}
						<Button
							disabled={busy}
							onClick={() =>
								void run(
									() => api.reopen(answer.id),
									messages.answered.reopened,
									() =>
										void navigate({
											to: "/i/$itemId",
											params: { itemId: answer.itemId },
											search: { from: answer.item.section },
										}),
								)
							}
						>
							{messages.answered.reopen}
						</Button>
					</div>
				</>
			)}
		</article>
	);
}
