import { t3NewThreadUrl, t3Prompt } from "@helm/core/t3-link";
import type { Item } from "@helm/core/view";
import { Check, Copy, ExternalLink, SquareTerminal } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button, buttonClass, Icon } from "../../components/ui";
import { useI18n } from "../../lib/i18n";

/**
 * "Samen afmaken in T3" (designs/item/open-in-t3_final.md): opens T3 Code with
 * a new thread and the standard prompt filled in. Nothing reaches an agent
 * until Eric sends it. A browser cannot tell whether T3 opened, so the prompt
 * can also be copied.
 */
export function OpenInT3({ item }: { item: Item }) {
	const { messages } = useI18n();
	const t = messages.t3;
	const titleId = useId();
	const [copied, setCopied] = useState(false);
	const [error, setError] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);

	if (item.kind !== "hands" || item.status !== "open") return null;

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(t3Prompt(item));
		} catch {
			setError(true);
			return;
		}
		setError(false);
		setCopied(true);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setCopied(false), 2000);
	};

	return (
		// biome-ignore lint/a11y/useSemanticElements: a card, not a form; the design asks for one labelled group
		<section
			role="group"
			aria-labelledby={titleId}
			data-testid="open-in-t3"
			className="grid gap-3 rounded-[12px] border border-line-2 bg-surface p-4"
		>
			<div className="flex items-start gap-3">
				<span className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-2">
					<Icon icon={SquareTerminal} size={16} />
				</span>
				<div className="grid min-w-0 flex-1 gap-0.5">
					<h3 id={titleId} className="m-0 text-sm font-semibold text-ink">
						{t.title}
					</h3>
					<p className="m-0 text-[13px] leading-5 text-ink-2">{t.body}</p>
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<a
					href={t3NewThreadUrl(item)}
					className={buttonClass("secondary")}
					data-t3-key
					aria-keyshortcuts="T"
				>
					<Icon icon={ExternalLink} size={14} />
					{t.open}
					<span
						aria-hidden="true"
						className="ml-1 hidden rounded border border-line-2 px-1 font-mono text-[11px] leading-4 text-ink-3 sm:inline"
					>
						T
					</span>
				</a>
				<Button variant="ghost" onClick={() => void copy()}>
					<Icon icon={copied ? Check : Copy} size={14} />
					{copied ? t.copied : t.copy}
				</Button>
				{/* Announces only the copy, not the label going back. */}
				<span role="status" className="sr-only">
					{copied ? t.copied : ""}
				</span>
				{error ? (
					<span role="alert" className="text-[13px] text-danger">
						{t.copyFailed}
					</span>
				) : null}
			</div>
		</section>
	);
}
