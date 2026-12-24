import { fmt } from "@helm/core/i18n";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Button, cx } from "../../components/ui";
import { useMessages } from "../../lib/i18n";
import { isListSource } from "../inbox/rows";
import { UNDO_MS, useAnswerQueue } from "./answer-queue";

/**
 * The one toast at the bottom (state S4): the pending answer with its
 * countdown and undo, a failed send with retry, or a short notice. Only one
 * shows: the pending answer first, then a failed send, then a notice. A
 * notice's 5 seconds count only while it shows.
 */
export function Toaster() {
	const queue = useAnswerQueue();
	const { answering, behalf } = useMessages();
	const navigate = useNavigate();
	const { pending, failed, notice } = queue;
	const noticeShows = !!notice && !pending && !failed;

	useEffect(() => {
		if (!notice || !noticeShows || notice.action) return;
		const id = setTimeout(queue.dismissNotice, 5000);
		return () => clearTimeout(id);
	}, [notice, noticeShows, queue.dismissNotice]);

	let content: React.ReactNode = null;
	if (pending?.kind === "reverse") {
		// N5: "Teruggedraaid · {answer}", "Gaat over 5 s naar {agent}", "Ongedaan".
		content = (
			<>
				<Countdown key={pending.deadline} />
				<span className="grid min-w-0 flex-1 basis-40 gap-0.5">
					<span className="line-clamp-2 font-semibold break-words">
						{pending.optionId === undefined
							? fmt(behalf.undoLaterTitle, { title: pending.label })
							: fmt(behalf.undoTitle, { answer: pending.label })}
					</span>
					<span className="text-[12.5px] text-[#aab2bd]">
						{fmt(
							pending.optionId === undefined
								? behalf.undoLaterBody
								: behalf.undoBody,
							{ agent: pending.agent },
						)}
					</span>
				</span>
				<button
					type="button"
					className="ml-auto shrink-0 font-semibold text-accent"
					onClick={queue.undo}
				>
					{behalf.undo}
				</button>
			</>
		);
	} else if (pending) {
		content = (
			<>
				{pending.paused ? null : <Countdown key={pending.deadline} />}
				{/* At least 10rem wide, else the buttons move to a row of their
				    own: a 40-character name then fits in 2 lines (APP-2014). */}
				<span className="line-clamp-2 min-w-0 flex-1 basis-40 break-words">
					{fmt(answering.toast, {
						choice: pending.label,
						id: pending.name,
					})}
				</span>
				<div className="ml-auto flex shrink-0 items-center gap-3">
					{pending.paused ? (
						<button
							type="button"
							className="font-semibold text-accent"
							onClick={queue.sendNow}
						>
							{answering.sendNow}
						</button>
					) : pending.kind === "item" ? (
						<button
							type="button"
							className="text-[#aab2bd] hover:text-white"
							onClick={() => {
								const { itemId, section } = pending;
								queue.addNote();
								void navigate({
									to: "/i/$itemId",
									params: { itemId },
									search: (prev) => ({
										from: isListSource(prev.from) ? prev.from : section,
									}),
								});
							}}
						>
							{answering.addNote}
						</button>
					) : null}
					<button
						type="button"
						className="font-semibold text-accent"
						onClick={queue.undo}
					>
						{answering.undo}
					</button>
				</div>
			</>
		);
	} else if (failed) {
		content = (
			<>
				<span className="min-w-0">
					<span className="font-semibold">
						{fmt(answering.toast, {
							choice: failed.label,
							id: failed.name,
						})}
					</span>{" "}
					{failed.message}
				</span>
				{failed.retryable && (
					<Button
						size="sm"
						variant="primary"
						className="ml-auto"
						onClick={queue.retry}
					>
						{answering.retry}
					</Button>
				)}
				<button
					type="button"
					aria-label={answering.cancel}
					className={cx(
						"text-[#aab2bd] hover:text-white",
						!failed.retryable && "ml-auto",
					)}
					onClick={queue.dismissFailed}
				>
					×
				</button>
			</>
		);
	} else if (notice && noticeShows) {
		content = (
			<>
				<span className="min-w-0">{notice.message}</span>
				{notice.action ? (
					<Button
						size="sm"
						variant="primary"
						className="ml-auto"
						onClick={() => {
							notice.action?.run();
							queue.dismissNotice();
						}}
					>
						{notice.action.label}
					</Button>
				) : null}
			</>
		);
	}

	return (
		<div
			aria-live="polite"
			className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4"
		>
			{content ? (
				<div
					data-testid="toast"
					className={cx(
						"pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-[var(--radius-card)] px-4 py-3 text-sm shadow-xl",
						pending && "flex-wrap",
						"border border-[#2a2f37] bg-[#14171c] text-[#eceef1]",
					)}
				>
					{content}
				</div>
			) : null}
		</div>
	);
}

/** A ring that empties over the undo window. */
function Countdown() {
	const r = 8;
	const length = 2 * Math.PI * r;
	return (
		<svg
			width="20"
			height="20"
			viewBox="0 0 20 20"
			aria-hidden="true"
			className="shrink-0 -rotate-90"
		>
			<circle
				cx="10"
				cy="10"
				r={r}
				fill="none"
				stroke="#3a404a"
				strokeWidth="2"
			/>
			<circle
				cx="10"
				cy="10"
				r={r}
				fill="none"
				stroke="var(--accent)"
				strokeWidth="2"
				strokeDasharray={length}
				className="motion-safe:animate-[helm-countdown_linear_forwards]"
				style={{
					animationDuration: `${UNDO_MS}ms`,
					["--helm-ring" as string]: `${length}`,
				}}
			/>
		</svg>
	);
}
