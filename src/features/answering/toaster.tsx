import { fmt } from "@helm/core/i18n";
import { useNavigate } from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { useEffect } from "react";
import { Button, cx, Icon } from "../../components/ui";
import { useMessages } from "../../lib/i18n";
import { isListSource } from "../inbox/rows";
import { UNDO_MS, useAnswerQueue } from "./answer-queue";

/**
 * The one toast at the bottom (state S4): the pending answer with its
 * countdown and undo, a failed send with retry, or a short notice. Only one
 * shows: the pending answer first, then a notice with an undo window (it is
 * newer than any failed send, and its undo only lasts 5 seconds), then a
 * failed send, then any other notice. A notice's 5 seconds count only while
 * it shows, so a T3-start confirmation and its undo are never used up
 * behind another toast (APP-1209).
 */
export function Toaster() {
	const queue = useAnswerQueue();
	const { answering } = useMessages();
	const navigate = useNavigate();
	const { pending, failed, notice } = queue;
	const noticeShows =
		!!notice && !pending && (!failed || notice.expires === true);

	useEffect(() => {
		if (!notice || !noticeShows || (notice.action && !notice.expires)) return;
		const id = setTimeout(queue.dismissNotice, 5000);
		return () => clearTimeout(id);
	}, [notice, noticeShows, queue.dismissNotice]);

	let content: React.ReactNode = null;
	if (pending) {
		content = (
			<>
				{pending.paused ? null : <Countdown key={pending.deadline} />}
				<span className="min-w-0 truncate">
					{fmt(answering.toast, {
						choice: pending.label,
						id: pending.displayId,
					})}
				</span>
				{pending.paused ? (
					<button
						type="button"
						className="shrink-0 font-semibold text-accent"
						onClick={queue.sendNow}
					>
						{answering.sendNow}
					</button>
				) : pending.kind === "item" ? (
					<button
						type="button"
						className="shrink-0 text-[#aab2bd] hover:text-white"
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
					className="ml-auto shrink-0 font-semibold text-accent"
					onClick={queue.undo}
				>
					{answering.undo}
				</button>
			</>
		);
	} else if (notice && noticeShows) {
		content = (
			<>
				{notice.tone === "danger" ? (
					<Icon icon={CircleAlert} className="shrink-0 text-danger" />
				) : null}
				<span className="grid min-w-0 gap-0.5">
					<span>{notice.message}</span>
					{notice.body ? (
						<span className="text-[12.5px] text-[#aab2bd]">{notice.body}</span>
					) : null}
				</span>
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
	} else if (failed) {
		content = (
			<>
				<span className="min-w-0">
					<span className="font-semibold">
						{fmt(answering.toast, {
							choice: failed.label,
							id: failed.displayId,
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
