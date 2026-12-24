import { errorMessage } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import { answerState, groupAnswersByDay } from "@helm/core/inbox";
import { answerMeta, issuesText } from "@helm/core/issue-refs";
import { writesFieldsDirectly } from "@helm/core/sections";
import type { Answer, SectionKey } from "@helm/core/view";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, CircleAlert, Clock } from "lucide-react";
import { useState } from "react";
import {
	Button,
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
import { useHelm, useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { useAnswerQueue } from "../answering/answer-queue";
import { NoteHistory } from "../item/ItemNotes";
import { DelegateAnswer, DelegateMark } from "./DelegateAnswer";

/**
 * Beantwoord (designs/helm_final.md "Beantwoord", B1 and B2): your answers,
 * newest first by day, and per answer what Helm did with it. A failed
 * delivery can be sent again; an answer can reopen its item.
 */
export function Answered({
	section,
	failed,
	a,
}: {
	section?: SectionKey;
	failed?: boolean;
	a?: string;
}) {
	const snapshot = useHelm();
	const { messages } = useI18n();
	const now = useNow();
	const answers = (snapshot?.answers ?? []).filter(
		(answer) =>
			(!section || answer.item.section === section) &&
			(!failed || answerState(answer) === "failed"),
	);
	const selected = snapshot?.answers.find((answer) => answer.id === a);

	const list = (
		<div className="pb-24">
			<header className="grid gap-3 px-4 pt-6 pb-4 sm:px-5">
				<h1 className="m-0 text-[22px] leading-7 font-semibold">
					{messages.answered.title}
				</h1>
				<div className="flex flex-wrap gap-2">
					{section ? (
						<Chip tone="accent">
							{fmt(messages.answered.filteredBy, {
								section: messages.sections[section],
							})}
						</Chip>
					) : null}
					<Link
						to="/beantwoord"
						search={(prev) => ({
							...prev,
							failed: failed ? undefined : true,
							a: undefined,
						})}
						aria-pressed={failed === true}
						className={cx(
							"inline-flex min-h-7 items-center rounded-md border px-2 text-[12.5px] font-medium no-underline",
							failed
								? "border-accent bg-accent-soft text-accent-text"
								: "border-line text-ink-2",
						)}
					>
						{messages.answered.onlyFailed}
					</Link>
					{section || failed ? (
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
			{!snapshot ? (
				<RowSkeleton label={messages.states.loading} />
			) : answers.length === 0 ? (
				<p className="m-0 px-5 py-10 text-center text-sm text-ink-2">
					{section
						? fmt(messages.answered.emptyFiltered, {
								section: messages.sections[section],
							})
						: messages.answered.empty}
				</p>
			) : (
				groupAnswersByDay(answers, now).map((group) => (
					<DayGroup
						key={String(group.day)}
						day={group.day}
						answers={group.answers}
						selectedId={a}
					/>
				))
			)}
		</div>
	);

	return (
		<div className="xl:grid xl:h-svh xl:grid-cols-[492px_minmax(0,1fr)]">
			<div
				className={cx(
					"min-w-0 xl:overflow-y-auto xl:border-r xl:border-line",
					selected && "hidden xl:block",
				)}
			>
				{list}
			</div>
			<div
				className={cx(
					"min-w-0 xl:overflow-y-auto",
					!selected && "hidden xl:block",
				)}
			>
				{selected ? (
					<AnswerDetail key={selected.id} answer={selected} />
				) : (
					<div className="grid h-full min-h-60 place-items-center px-8 text-center text-sm text-ink-3">
						{messages.item.pickOne}
					</div>
				)}
			</div>
		</div>
	);
}

function DayGroup({
	day,
	answers,
	selectedId,
}: {
	day: "today" | "yesterday" | number;
	answers: Answer[];
	selectedId?: string;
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
						selected={answer.id === selectedId}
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
	selected,
}: {
	answer: Answer;
	selected: boolean;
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
					{answer.delegate ? (
						<>
							{fmt(messages.delegationWeb.markAgent, {
								agent: answer.delegate.name,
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
				<Chip tone={STATE_TONE[state]}>
					<Icon icon={STATE_ICON[state]} size={12} />
					{messages.answered.states[state]}
				</Chip>
			</span>
		</li>
	);
}

function AnswerDetail({ answer }: { answer: Answer }) {
	const { messages, locale } = useI18n();
	const api = useHelmApi();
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
					{answer.delegate ? <DelegateMark /> : null}
					{answer.item.app ? <Chip>{answer.item.app}</Chip> : null}
				</div>
				<h1 className="m-0 text-[22px] leading-7 font-semibold text-balance">
					{answer.item.title}
				</h1>
			</header>
			{answer.delegate ? (
				<DelegateAnswer answer={answer} />
			) : (
				<section className="grid gap-2">
					<SectionLabel>{messages.answered.yourAnswer}</SectionLabel>
					<div className="grid gap-1 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3">
						<span className="text-[15px] font-semibold">{answer.choice}</span>
						{answer.note ? (
							<p className="m-0 text-sm leading-6 text-ink-2">{answer.note}</p>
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
			<NoteHistory itemId={answer.itemId} />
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
										delivery.state === "failed" ? "text-danger" : "text-ink-3",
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
							void run(() => api.resend(answer.id), messages.answered.resent)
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
		</article>
	);
}
