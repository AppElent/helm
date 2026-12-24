import { fmt } from "@helm/core/i18n";
import type { Answer, Item } from "@helm/core/view";
import { Check, TriangleAlert } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button, Icon, Modal } from "../../components/ui";
import { formatTime } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { behalfAgent, receivingAgent } from "./behalf";

/**
 * N4 / W4, "Terugdraaien": the agent's choice checked and disabled, the
 * other options with "Kies" (keys 1, 2…), "Later beslissen" and a note for
 * the agent. N4a: after the agent reported it acted, a warning on top.
 * Choosing closes the dialog; the caller starts the 5 s undo.
 */
export function ReverseDialog({
	open,
	answer,
	item,
	offline = false,
	onClose,
	onChoose,
}: {
	open: boolean;
	/** Connectivity dropped: nothing can be chosen until it is back (N7). */
	offline?: boolean;
	answer: Answer;
	item: Item;
	onClose: () => void;
	/** `undefined` for "Later beslissen". */
	onChoose: (optionId: string | undefined, note: string) => void;
}) {
	const { messages, locale } = useI18n();
	const copy = messages.behalf;
	const titleId = useId();
	const noteId = useId();
	const [note, setNote] = useState("");
	const others = item.options.filter((_, i) => i !== answer.choiceIndex);
	const chosen = item.options[answer.choiceIndex];

	useEffect(() => {
		if (open) setNote("");
	}, [open]);

	useEffect(() => {
		if (!open || offline) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey) return;
			const target = event.target;
			if (
				target instanceof Element &&
				target.closest("input, textarea, select")
			)
				return;
			const index = Number(event.key) - 1;
			const option = Number.isInteger(index) ? others[index] : undefined;
			if (!option) return;
			event.preventDefault();
			onChoose(option.id, note);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open, offline, others, note, onChoose]);

	const acted = answer.ack?.outcome === "done" ? answer.ack : undefined;
	const row =
		"flex items-start gap-3 rounded-[var(--radius-card)] border border-line px-4 py-3";

	return (
		<Modal open={open} onClose={onClose} labelledBy={titleId}>
			{acted ? (
				<div
					role="note"
					className="flex gap-2.5 rounded-[var(--radius-card)] border border-accent bg-accent-soft px-4 py-3 text-sm leading-6"
				>
					<Icon
						icon={TriangleAlert}
						size={17}
						className="mt-0.5 shrink-0 text-accent-text"
					/>
					<p className="m-0">
						{fmt(copy.acted, {
							ack: acted.result ?? copy.ackDone,
							time: formatTime(acted.at, locale),
						})}
					</p>
				</div>
			) : null}
			<div className="grid gap-1">
				<h2 id={titleId} className="m-0 text-[17px] font-semibold">
					{copy.reverse}
				</h2>
				<p className="m-0 text-sm leading-6 text-ink-2">
					{fmt(copy.reverseIntro, {
						agent: receivingAgent(item, messages),
					})}
				</p>
			</div>
			{offline ? (
				<p role="status" className="m-0 text-[13px] leading-5 text-ink-2">
					{copy.offline}
				</p>
			) : null}
			<ul className="m-0 grid list-none gap-2 p-0">
				{chosen ? (
					<li aria-disabled="true" className={`${row} bg-surface-2 text-ink-2`}>
						<span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-accent-soft text-accent-text">
							<Icon icon={Check} size={14} />
						</span>
						<span className="grid min-w-0 flex-1 gap-0.5">
							<span className="text-[14.5px] font-semibold">
								{chosen.label}
							</span>
							<span className="text-[12.5px] text-ink-3">
								{fmt(copy.chosenBy, { agent: behalfAgent(answer, messages) })}
							</span>
						</span>
					</li>
				) : null}
				{others.map((option, i) => (
					<li key={option.id} className={`${row} bg-surface`}>
						<span
							aria-hidden="true"
							className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border border-line-2 text-[12px] font-semibold text-ink-2"
						>
							{i + 1}
						</span>
						<span className="grid min-w-0 flex-1 gap-0.5">
							<span
								id={`${titleId}-option-${i}`}
								className="text-[14.5px] font-semibold"
							>
								{option.label}
							</span>
							{option.consequence ? (
								<span className="text-[13px] leading-5 text-ink-2">
									{option.consequence}
								</span>
							) : null}
						</span>
						<Button
							size="sm"
							variant="primary"
							aria-keyshortcuts={String(i + 1)}
							aria-describedby={`${titleId}-option-${i}`}
							disabled={offline}
							onClick={() => onChoose(option.id, note)}
						>
							{copy.choose}
						</Button>
					</li>
				))}
				<li className={`${row} bg-surface`}>
					<span className="grid min-w-0 flex-1 gap-0.5">
						<span className="text-[14.5px] font-semibold">
							{copy.decideLater}
						</span>
						<span className="text-[13px] leading-5 text-ink-2">
							{note.trim()
								? `${copy.laterHint} ${copy.laterNoNote}`
								: copy.laterHint}
						</span>
					</span>
					<Button
						size="sm"
						disabled={offline}
						onClick={() => onChoose(undefined, note)}
					>
						{copy.decideLater}
					</Button>
				</li>
			</ul>
			<label htmlFor={noteId} className="grid gap-1.5 text-[13px] text-ink-2">
				{copy.note}
				<textarea
					id={noteId}
					rows={2}
					value={note}
					onChange={(event) => setNote(event.target.value)}
					className="min-h-16 w-full resize-y rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-sm leading-6 text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent"
				/>
			</label>
			<div className="flex justify-end">
				<Button variant="ghost" onClick={onClose}>
					{messages.answering.cancel}
				</Button>
			</div>
		</Modal>
	);
}
