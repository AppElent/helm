import { useParams } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Button, Modal } from "../../components/ui";
import { useMessages } from "../../lib/i18n";
import { useAnswerQueue } from "./answer-queue";

/**
 * State S7 (designs/helm_final.md "Recent confirmation"): a merge or release
 * answer without a sign-in from the last 5 minutes asks first. On the item
 * itself this is an inline callout (`ConfirmCallout`); a one-tap answer from
 * a list asks in a dialog.
 */
export function ConfirmDialog() {
	const queue = useAnswerQueue();
	const { itemId } = useParams({ strict: false }) as { itemId?: string };
	const titleId = useId();
	const open = queue.confirming !== null && queue.confirming.itemId !== itemId;
	return (
		<Modal open={open} onClose={queue.cancelConfirm} labelledBy={titleId}>
			<ConfirmBody titleId={titleId} />
		</Modal>
	);
}

export function ConfirmCallout() {
	const titleId = useId();
	return (
		<div
			role="alertdialog"
			aria-labelledby={titleId}
			className="grid gap-3 rounded-[var(--radius-card)] border border-accent bg-accent-soft px-4 py-3"
		>
			<ConfirmBody titleId={titleId} />
		</div>
	);
}

function ConfirmBody({ titleId }: { titleId: string }) {
	const queue = useAnswerQueue();
	const { answering } = useMessages();
	const [busy, setBusy] = useState(false);
	const choice = queue.confirming;
	return (
		<>
			<div className="grid gap-1">
				<h2 id={titleId} className="m-0 text-[15px] font-semibold">
					{answering.confirmTitle}
				</h2>
				<p className="m-0 text-sm leading-6 text-ink-2">
					{answering.confirmBody}
				</p>
				{choice ? (
					<p className="m-0 text-sm font-medium">
						{choice.label} · {choice.displayId}
					</p>
				) : null}
			</div>
			<div className="flex flex-wrap gap-2">
				<Button
					variant="primary"
					disabled={busy}
					onClick={async () => {
						setBusy(true);
						await queue.confirm();
						setBusy(false);
					}}
				>
					{answering.continue}
				</Button>
				<Button variant="ghost" onClick={queue.cancelConfirm}>
					{answering.cancel}
				</Button>
			</div>
		</>
	);
}
