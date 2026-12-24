import { fmt } from "@helm/core/i18n";
import { isPromptKind, promptHeader } from "@helm/core/model";
import type { Item } from "@helm/core/view";
import { ClipboardList, SquareTerminal } from "lucide-react";
import { Chip, CopyButton, Icon } from "../../components/ui";
import { formatDate, formatTime } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { RichText } from "./rich-text";

/** Whether an item is a Claude Code prompt (APP-1170). */
export function isPrompt(item: Pick<Item, "kind">): boolean {
	return isPromptKind(item.kind);
}

/** The kind chip of a prompt: "toestemming" or "plan", with its icon. */
export function PromptChip({ item }: { item: Item }) {
	const { messages } = useI18n();
	const plan = item.kind === "plan";
	return (
		<Chip>
			<Icon icon={plan ? ClipboardList : SquareTerminal} size={12} />
			{plan
				? messages.prompt.plan.kindChip
				: messages.prompt.permission.kindChip}
		</Chip>
	);
}

/**
 * What Claude Code asks about, always whole and never folded away
 * (designs/item/plan-permission_final.md, choice 3A): the command with its
 * tool and folder, or the plan. Shown above the answer buttons.
 */
export function PromptBody({
	item,
	onImage,
}: {
	item: Item;
	/** Opens an inline plan image in the item's viewer (APP-1836). */
	onImage?: (url: string, from: HTMLElement) => void;
}) {
	const { messages } = useI18n();
	const body = item.details ?? "";
	if (item.kind === "plan") {
		return (
			<div className="rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3 text-sm leading-6 text-ink">
				<RichText source={body} onImage={onImage} />
			</div>
		);
	}
	const { tool, folder } = promptHeader(item.summary);
	return (
		<div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
			<div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2 py-1 pr-1 pl-3 text-[12.5px] font-semibold text-ink-2">
				<span>{tool}</span>
				<CopyButton value={body} compact />
			</div>
			<pre className="m-0 overflow-x-auto px-3 py-2.5 font-mono text-[13px] leading-5 wrap-break-word whitespace-pre-wrap text-ink">
				{body}
			</pre>
			{folder ? (
				<div className="border-t border-line px-3 py-1.5 text-[12px] text-ink-3">
					{messages.prompt.folder}: <span className="font-mono">{folder}</span>
				</div>
			) : null}
		</div>
	);
}

/**
 * A prompt that closed without an answer in Helm: the terminal answered
 * first. Nothing for the owner to do.
 */
export function PromptClosed({ item }: { item: Item }) {
	const { messages, locale } = useI18n();
	if (item.status === "open" || item.outcome !== "answeredElsewhere")
		return null;
	return (
		<div
			role="status"
			className="flex gap-2.5 rounded-[var(--radius-card)] border border-line bg-surface-2 px-4 py-3 text-sm leading-6"
		>
			<Icon
				icon={SquareTerminal}
				size={17}
				className="mt-0.5 shrink-0 text-ink-2"
			/>
			<p className="m-0">
				<strong className="font-semibold">
					{messages.prompt.answeredInTerminalTitle}
				</strong>{" "}
				{fmt(messages.prompt.answeredInTerminal, {
					time: formatTime(item.closedAt ?? item.createdAt, locale),
				})}
			</p>
		</div>
	);
}

/** "Akkoord op {date} om {time}, in Helm." after a plan's approval. */
export function planApprovedText(
	messages: ReturnType<typeof useI18n>["messages"],
	at: number,
	locale: ReturnType<typeof useI18n>["locale"],
) {
	return fmt(messages.prompt.planApproved, {
		date: formatDate(at, locale),
		time: formatTime(at, locale),
	});
}
