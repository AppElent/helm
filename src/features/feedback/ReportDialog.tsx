import {
	type FeedbackEntry,
	type FeedbackKind,
	itemIdFromPath,
} from "@helm/core/feedback";
import { useMatches, useRouterState } from "@tanstack/react-router";
import { Lightbulb, type LucideIcon, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { Button, Icon, Modal } from "../../components/ui";
import { useI18n } from "../../lib/i18n";
import {
	feedbackFormAvailable,
	openFeedbackForm,
} from "../../lib/observability/feedback";

/**
 * Melden (APP-1834, designs/feedback/melden_final.md): the reader first
 * picks Probleem or Verbetering, then Sentry's form opens titled for it. The
 * report carries the kind, the route and the open item as tags. When the form
 * cannot open (local runs) the dialog stays and says so.
 */
export function useReport(entry: FeedbackEntry, beforeForm?: () => void) {
	const { messages } = useI18n();
	const text = messages.feedback;
	const titleId = useId();
	const [open, setOpen] = useState(false);
	const [unavailable, setUnavailable] = useState(false);
	// The route template (`/_app/i/$itemId`), never the URL someone typed.
	const routeId = useMatches({
		select: (matches) => matches[matches.length - 1]?.routeId,
	});
	const pathname = useRouterState({ select: (s) => s.location.pathname });

	const start = () => {
		setUnavailable(false);
		setOpen(true);
	};
	const close = () => setOpen(false);
	const choose = (kind: FeedbackKind) => {
		if (!feedbackFormAvailable()) {
			setUnavailable(true);
			return;
		}
		// Close first: the open dialog sits in the top layer, over Sentry's form.
		setOpen(false);
		beforeForm?.();
		openFeedbackForm(text, {
			kind,
			entry,
			route: routeId,
			itemId: itemIdFromPath(pathname),
		}).catch(() => {
			setUnavailable(true);
			setOpen(true);
		});
	};

	const dialog = (
		<Modal open={open} onClose={close} labelledBy={titleId}>
			<h2 id={titleId} className="m-0 text-base font-semibold text-ink">
				{text.choose}
			</h2>
			<div className="grid gap-2">
				<KindChoice
					icon={TriangleAlert}
					title={text.problem}
					hint={text.problemHint}
					onClick={() => choose("problem")}
				/>
				<KindChoice
					icon={Lightbulb}
					title={text.improvement}
					hint={text.improvementHint}
					onClick={() => choose("improvement")}
				/>
			</div>
			{unavailable ? (
				<p role="alert" className="m-0 text-[12.5px] text-danger">
					{text.unavailable}
				</p>
			) : null}
			<div className="flex justify-end">
				<Button onClick={close}>{text.cancel}</Button>
			</div>
		</Modal>
	);
	return { start, dialog };
}

function KindChoice({
	icon,
	title,
	hint,
	onClick,
}: {
	icon: LucideIcon;
	title: string;
	hint: string;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="flex min-h-14 w-full items-center gap-3 rounded-[var(--radius-control)] border border-line bg-surface px-3.5 py-2.5 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
		>
			<span className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] bg-surface-2 text-ink-2">
				<Icon icon={icon} size={18} />
			</span>
			<span className="grid gap-0.5">
				<span className="text-sm font-semibold text-ink">{title}</span>
				<span className="text-[12.5px] text-ink-3">{hint}</span>
			</span>
		</button>
	);
}
