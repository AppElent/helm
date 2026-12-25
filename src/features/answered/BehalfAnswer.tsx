import { canReverse, isBehalf, reversibleUntil } from "@helm/core/behalf";
import { fmt } from "@helm/core/i18n";
import { itemName } from "@helm/core/issue-refs";
import { type Answer, type Item, prHead } from "@helm/core/view";
import { Timer, Undo, UserRoundCheck, WifiOff } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button, Chip, Icon, SectionLabel } from "../../components/ui";
import { formatDateTime, useNow } from "../../lib/format";
import { useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { useOnline } from "../../lib/online";
import { useAnswerQueue } from "../answering/answer-queue";
import { ConfirmCallout } from "../answering/confirm";
import {
	behalfAgent,
	defaultWaitMs,
	durationText,
	receivingAgent,
	splitAround,
} from "./behalf";
import { ReverseDialog } from "./ReverseDialog";

/**
 * "Namens jou" on an answer (designs/delegation/delegation_final.md N3–N7,
 * D3): the mark, the block that takes the place of "Jouw antwoord", the
 * reversal controls and, after a reversal, the struck-through history.
 */

/** Whether an answer came from a delegate or the recommendation. */
export function onBehalf(answer: Pick<Answer, "via" | "delegate">): boolean {
	return isBehalf(answer.via) || answer.delegate !== undefined;
}

/** The header chip: icon plus word, never colour alone. */
export function BehalfMark({ answer }: { answer: Pick<Answer, "via"> }) {
	const { messages } = useI18n();
	return (
		<Chip tone="accent">
			<Icon
				icon={answer.via === "default" ? Timer : UserRoundCheck}
				size={13}
			/>
			{messages.delegationWeb.mark}
		</Chip>
	);
}

/** A message with `{answer}` in bold, the other placeholders filled in. */
function WithAnswer({
	template,
	params,
	answer,
}: {
	template: string;
	params: Record<string, string>;
	answer: string;
}) {
	const [before, after] = splitAround(fmt(template, params), "{answer}");
	return (
		<>
			{before}
			<strong className="font-semibold">{answer}</strong>
			{after}
		</>
	);
}

/** "commit {sha}" with the SHA as code. */
function Commit({ template, sha }: { template: string; sha: string }) {
	const [before, after] = splitAround(template, "{sha}");
	return (
		<>
			{before}
			<code className="font-mono">{sha}</code>
			{after}
		</>
	);
}

/**
 * Who chose what, when, under which rule, and why: the card on its own,
 * without the reversal controls (also in tests and Beantwoord's detail).
 */
export function BehalfAnswer({
	answer,
	item,
	children,
}: {
	answer: Answer;
	/** For a default answer's wait; without it the wait is left out. */
	item?: Pick<Item, "createdAt">;
	children?: ReactNode;
}) {
	const { messages, locale } = useI18n();
	const copy = messages.behalf;
	const now = useNow();
	const isDefault = answer.via === "default";
	const agent = behalfAgent(answer, messages);
	const when = formatDateTime(answer.at, locale);
	const rule = answer.rule?.name;
	const meta = isDefault
		? fmt(rule ? copy.afterWait : copy.afterWaitNoRule, {
				when,
				wait: durationText(
					item ? defaultWaitMs(answer, item) : 0,
					messages.row,
				),
				rule: rule ?? "",
			})
		: fmt(rule ? copy.meta : copy.metaNoRule, { when, rule: rule ?? "" });
	const until = formatDateTime(reversibleUntil(answer), locale);
	const a11y = canReverse(answer, now)
		? fmt(copy.a11yMark, { agent, answer: answer.choice, when: until })
		: fmt(copy.a11yMarkFinal, { agent, answer: answer.choice });
	return (
		<section className="grid gap-2 [overflow-wrap:anywhere]">
			<SectionLabel>{messages.delegationWeb.title}</SectionLabel>
			<div className="grid gap-1.5 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3">
				<p className="m-0 flex gap-2 text-[15px] leading-6">
					<Icon
						icon={isDefault ? Timer : UserRoundCheck}
						size={17}
						className="mt-[3px] shrink-0 text-accent-text"
					/>
					<span className="sr-only">{a11y}</span>
					<span aria-hidden="true">
						<WithAnswer
							template={isDefault ? copy.byDefault : copy.byAgent}
							params={{ agent }}
							answer={answer.choice}
						/>
					</span>
				</p>
				<span className="text-[12.5px] text-ink-3">
					{meta}
					{answer.headSha ? (
						<>
							{" · "}
							<Commit template={copy.commit} sha={answer.headSha} />
						</>
					) : null}
				</span>
				{answer.note && !isDefault ? (
					<p className="m-0 text-sm leading-6 whitespace-pre-wrap text-ink-2">
						{fmt(copy.reason, { reason: answer.note })}
					</p>
				) : null}
				{children}
			</div>
		</section>
	);
}

/**
 * The block on an answered item (N3, D3): the card, then "Kan tot …" with
 * "Terugdraaien" (shortcut R), or "Terugdraaien kon tot …" once the 24
 * hours passed (N6). Offline it says so and the button waits (N7).
 */
export function BehalfBlock({ answer, item }: { answer: Answer; item?: Item }) {
	const { messages, locale } = useI18n();
	const copy = messages.behalf;
	const queue = useAnswerQueue();
	const online = useOnline();
	const now = useNow(30_000);
	const [reversing, setReversing] = useState(false);
	const open = canReverse(answer, now);
	const until = formatDateTime(reversibleUntil(answer), locale);
	const pending =
		queue.pending?.kind === "reverse" && queue.pending.answerId === answer.id;
	const failed =
		queue.failed?.kind === "reverse" && queue.failed.answerId === answer.id
			? queue.failed
			: null;
	const sending = queue.isSending(answer.itemId);

	const choose = (optionId: string | undefined, note: string) => {
		if (!item || !online) return;
		setReversing(false);
		const option = item.options.find((o) => o.id === optionId);
		queue.choose({
			kind: "reverse",
			itemId: item.id,
			answerId: answer.id,
			optionId: option?.id,
			label: option ? option.label : itemName(item, messages.issueRefs),
			name: itemName(item, messages.issueRefs),
			agent: receivingAgent(item, messages),
			// "Later beslissen" creates no answer, so it carries no note.
			note: option ? note.trim() || undefined : undefined,
			section: item.section,
			version: item.version,
			headSha: option && item.kind === "merge" ? prHead(item) : undefined,
		});
	};

	return (
		<>
			<BehalfAnswer answer={answer} item={item}>
				{open ? (
					<div className="mt-1 grid gap-2 border-t border-line pt-2.5">
						{!online ? (
							<p
								role="status"
								className="m-0 flex gap-2 text-[13px] leading-5 text-ink-2"
							>
								<Icon icon={WifiOff} size={15} className="mt-0.5 shrink-0" />
								{copy.offline}
							</p>
						) : null}
						<div className="flex flex-wrap items-center justify-between gap-2">
							<span className="text-[13px] text-ink-2">
								{fmt(copy.until, { when: until })}
							</span>
							{item ? (
								<Button
									size="sm"
									data-reverse-key
									aria-keyshortcuts="R"
									disabled={!online || pending || sending}
									onClick={() => setReversing(true)}
								>
									<Icon icon={Undo} size={14} />
									{copy.reverse}
								</Button>
							) : null}
						</div>
						{failed ? (
							<p role="alert" className="m-0 text-[13px] text-danger">
								{failed.message}
							</p>
						) : null}
					</div>
				) : answer.reversed ? null : (
					<p className="m-0 mt-1 border-t border-line pt-2.5 text-[13px] text-ink-3">
						{fmt(copy.passed, { when: until })}
					</p>
				)}
			</BehalfAnswer>
			{item && queue.confirming?.itemId === item.id ? <ConfirmCallout /> : null}
			{item ? (
				<ReverseDialog
					open={reversing}
					answer={answer}
					item={item}
					offline={!online}
					onClose={() => setReversing(false)}
					onChoose={choose}
				/>
			) : null}
		</>
	);
}

const NO_ANSWERS: Answer[] = [];

/**
 * The answers the user reversed on one item, oldest first; `[]` when none or
 * not `enabled`, `undefined` while loading, so the detail can wait for it
 * instead of switching from the plain answer to the history card.
 */
export function useReversed(
	itemId: string,
	enabled: boolean,
): Answer[] | undefined {
	const api = useHelmApi();
	const [result, setResult] = useState<{ itemId: string; answers: Answer[] }>();
	useEffect(() => {
		if (!enabled) return;
		return api.watchReversed(itemId, (answers) =>
			setResult({ itemId, answers }),
		);
	}, [api, itemId, enabled]);
	if (!enabled) return NO_ANSWERS;
	return result?.itemId === itemId ? result.answers : undefined;
}

/**
 * N5, after a reversal: the old answers struck through with "teruggedraaid",
 * then "Jouw antwoord" with the user's own.
 */
export function ReversedAnswer({
	answer,
	reversed,
}: {
	answer: Answer;
	reversed: Answer[];
}) {
	const { messages, locale } = useI18n();
	const copy = messages.behalf;
	return (
		<div className="grid gap-4 [overflow-wrap:anywhere]">
			{reversed.length > 0 ? (
				<section className="grid gap-2">
					<SectionLabel>{messages.delegationWeb.title}</SectionLabel>
					<ul className="m-0 grid list-none gap-2 p-0">
						{reversed.map((old) => (
							<li
								key={old.id}
								className="grid gap-1 rounded-[var(--radius-card)] border border-line bg-surface-2 px-4 py-3"
							>
								<span className="flex flex-wrap items-center gap-2 text-sm">
									<Icon
										icon={old.via === "default" ? Timer : UserRoundCheck}
										size={15}
										className="shrink-0 text-ink-3"
									/>
									<s className="text-ink-2">
										{fmt(
											old.via === "default" ? copy.byDefault : copy.byAgent,
											{ agent: behalfAgent(old, messages), answer: old.choice },
										)}
									</s>
									<Chip tone="danger">{copy.reversedChip}</Chip>
								</span>
								<span className="text-[12.5px] text-ink-3">
									{fmt(old.rule ? copy.meta : copy.metaNoRule, {
										when: formatDateTime(old.at, locale),
										rule: old.rule?.name ?? "",
									})}
								</span>
							</li>
						))}
					</ul>
				</section>
			) : null}
			<YourAnswer answer={answer} />
		</div>
	);
}

/** "Jouw antwoord": the user's own choice, note and time. */
export function YourAnswer({ answer }: { answer: Answer }) {
	const { messages, locale } = useI18n();
	return (
		<section className="grid gap-2">
			<SectionLabel>{messages.behalf.yourAnswer}</SectionLabel>
			<div className="grid gap-1 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3">
				<span className="text-[15px] font-semibold">{answer.choice}</span>
				<CheckResults answer={answer} />
				{answer.note ? (
					<p className="m-0 text-sm leading-6 whitespace-pre-wrap text-ink-2">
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
	);
}
export function CheckResults({ answer }: { answer: Answer }) {
	const { messages } = useI18n();
	return (
		<>
			{answer.checkResults?.map((r) => (
				<div key={r.id} className="grid gap-1 border-t border-line py-3">
					<strong>{r.scenario}</strong>
					<span className="text-ink-2">{r.expected}</span>
					<b>{messages.item[r.result]}</b>
					{r.comment && (
						<span className="whitespace-pre-wrap">{r.comment}</span>
					)}
				</div>
			))}
		</>
	);
}
