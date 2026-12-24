import { fmt } from "@helm/core/i18n";
import {
	type InlineSpan,
	LONG_VALUE,
	parseInline,
	parseRichBlocks,
	type RichBlock,
	stepParts,
} from "@helm/core/rich-text";
import { Check } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { CopyButton, CopyField, Icon } from "../../components/ui";
import { useI18n } from "../../lib/i18n";

/**
 * Safe Markdown renderer for Helm items: `code`, **bold**, [links](https://...),
 * headings, images (`![alt](https://...)`), "- " bullets, "1. " steps and
 * fenced code blocks, which keep their indentation. In a hand-off a step's
 * values stay in its sentence as chips that copy on click, and a long value
 * gets a copy row where the sentence names it (APP-1941). In every item, a
 * fenced block and a value over `LONG_VALUE` copy whole with one click
 * (APP-1995). No HTML is ever interpreted.
 */
export function InlineText({ text }: { text: string }) {
	return <Spans spans={parseInline(text)} />;
}

/** A value in a sentence that copies itself on click. */
function CopyChip({ value }: { value: string }) {
	const { messages } = useI18n();
	const [copied, setCopied] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const copy = () => {
		void navigator.clipboard?.writeText(value).then(() => {
			setCopied(true);
			clearTimeout(timer.current);
			timer.current = setTimeout(() => setCopied(false), 2000);
		});
	};
	return (
		<button
			type="button"
			onClick={copy}
			title={copied ? messages.item.copied : messages.item.copy}
			aria-label={
				copied ? messages.item.copied : fmt(messages.item.copyValue, { value })
			}
			className="inline cursor-copy rounded bg-surface-2 px-1 py-px font-mono text-[0.92em] whitespace-normal text-ink [overflow-wrap:anywhere] hover:bg-line focus-visible:outline-2 focus-visible:outline-accent"
		>
			{value}
			{copied ? (
				<Icon icon={Check} size={12} className="ml-1 inline align-[-1px]" />
			) : null}
		</button>
	);
}

function Spans({
	spans,
	copyable = false,
}: {
	spans: InlineSpan[];
	/** Code spans copy on click (a hand-off's values). */
	copyable?: boolean;
}) {
	return (
		<>
			{spans.map((span, i) => {
				if (span.type === "code" && copyable) {
					// A chip wraps as a whole; the punctuation right after it stays on its line.
					const next = spans[i + 1];
					const glued =
						next?.type === "text" ? next.text.match(/^[,.;:!?)]+/)?.[0] : "";
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: static split of one string
						<span key={i} className="whitespace-nowrap">
							<CopyChip value={span.text} />
							{glued}
						</span>
					);
				}
				const prev = spans[i - 1];
				if (copyable && span.type === "text" && prev?.type === "code") {
					const rest = span.text.replace(/^[,.;:!?)]+/, "");
					// biome-ignore lint/suspicious/noArrayIndexKey: static split of one string
					return <Fragment key={i}>{rest}</Fragment>;
				}
				if (span.type === "code") {
					return (
						<code
							// biome-ignore lint/suspicious/noArrayIndexKey: static split of one string
							key={i}
							className="rounded bg-surface-2 px-1 py-px font-mono text-[0.92em]"
						>
							{span.text}
						</code>
					);
				}
				if (span.type === "bold") {
					return (
						<strong
							// biome-ignore lint/suspicious/noArrayIndexKey: static split of one string
							key={i}
							className="font-semibold text-ink"
						>
							{span.text}
						</strong>
					);
				}
				if (span.type === "link") {
					return (
						<a
							// biome-ignore lint/suspicious/noArrayIndexKey: static split of one string
							key={i}
							href={span.url}
							target="_blank"
							rel="noreferrer"
							className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
						>
							{span.label}
						</a>
					);
				}
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: static split of one string
					<Fragment key={i}>{span.text}</Fragment>
				);
			})}
		</>
	);
}

export type Block = RichBlock;

export function parseBlocks(source: string): Block[] {
	return parseRichBlocks(source);
}

/** Whether a line names a value that gets its own copy row. */
function hasLongValue(text: string): boolean {
	return parseInline(text).some(
		(span) => span.type === "code" && span.text.length > LONG_VALUE,
	);
}

/**
 * A line in reading order: its sentence, and a copy row per long value where
 * the sentence names it. In a hand-off its short values are chips that copy;
 * elsewhere they stay plain code.
 */
export function Line({
	text,
	copyable = false,
}: {
	text: string;
	copyable?: boolean;
}) {
	const parts = stepParts(text, { keepSeparators: !copyable });
	if (!parts.some((part) => part.type === "copy"))
		return (
			<span className="min-w-0">
				<Spans spans={parseInline(text)} copyable={copyable} />
			</span>
		);
	return (
		<div className="grid min-w-0 flex-1 gap-2">
			{parts.map((part, i) =>
				part.type === "copy" ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: parts of one static line
					<CopyField key={i} value={part.text} />
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: parts of one static line
					<span key={i}>
						<Spans spans={part.spans} copyable={copyable} />
					</span>
				),
			)}
		</div>
	);
}

export function RichText({
	source,
	hideImages = false,
	handOff = false,
	className = "gap-3 text-ink",
	onImage,
}: {
	source: string;
	hideImages?: boolean;
	/** Opens the item's image viewer at a clicked image (APP-1836); without it an image opens in a new tab. */
	onImage?: (url: string, from: HTMLElement) => void;
	/** A hands item: every value copies on click, not only long ones and code blocks. */
	handOff?: boolean;
	/** Gap and text colour; the summary is quieter than the details. */
	className?: string;
}): ReactNode {
	const { messages } = useI18n();
	return (
		<div className={`grid text-sm leading-6 ${className}`}>
			{parseRichBlocks(source).map((block, i) => {
				if (block.type === "image") {
					if (hideImages) return null;
					const caption = block.alt || messages.item.preview;
					return (
						<figure
							// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
							key={i}
							className="m-0 grid gap-1.5 overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface-2"
						>
							{onImage ? (
								<button
									type="button"
									onClick={(event) => onImage(block.url, event.currentTarget)}
									aria-label={fmt(messages.item.viewImage, { label: caption })}
									aria-haspopup="dialog"
									className="block w-full cursor-zoom-in p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
								>
									<img
										src={block.url}
										alt={caption}
										loading="lazy"
										className="block max-h-[420px] w-full object-contain bg-surface"
									/>
								</button>
							) : (
								<a href={block.url} target="_blank" rel="noreferrer">
									<img
										src={block.url}
										alt={caption}
										loading="lazy"
										className="block max-h-[420px] w-full object-contain bg-surface"
									/>
								</a>
							)}
							{block.alt ? (
								<figcaption className="px-3 pb-2 text-[12px] text-ink-3">
									{block.alt}
								</figcaption>
							) : null}
						</figure>
					);
				}
				if (block.type === "heading") {
					const className = "m-0 pt-1 text-[14px] font-semibold text-ink";
					// A heading that names a long value holds its copy row, so it is not an h3.
					return hasLongValue(block.text) ? (
						// biome-ignore lint/a11y/useSemanticElements: an h3 may hold only phrasing content, not the copy row
						<div
							// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
							key={i}
							role="heading"
							aria-level={3}
							className={className}
						>
							<Line text={block.text} />
						</div>
					) : (
						// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
						<h3 key={i} className={className}>
							<InlineText text={block.text} />
						</h3>
					);
				}
				if (block.type === "steps") {
					return (
						<ol
							// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
							key={i}
							start={block.start}
							className="m-0 grid list-none gap-3 p-0"
						>
							{block.items.map((item, n) => (
								<li key={item} className="flex gap-3">
									<span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-semibold text-ink-2">
										{(block.start ?? 1) + n}
									</span>
									<Line text={item} copyable={handOff} />
								</li>
							))}
						</ol>
					);
				}
				if (block.type === "code") {
					// A labelled, focusable region, so a keyboard can scroll a long line (axe scrollable-region-focusable).
					const pre = (
						// biome-ignore lint/a11y/useSemanticElements: the pre is the code, and also the scroll region
						<pre
							// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
							key={i}
							role="region"
							aria-label={messages.item.codeBlock}
							// biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard must reach the scroll region
							tabIndex={0}
							className="m-0 overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface-2 py-2.5 pr-11 pl-3 font-mono text-[13px] leading-5 [tab-size:4] whitespace-pre text-ink focus-visible:outline-2 focus-visible:outline-accent"
						>
							<code>{block.text}</code>
						</pre>
					);
					// A command or block copies whole, right where it is named.
					return (
						<div
							// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
							key={i}
							className="relative min-w-0"
						>
							{pre}
							<div className="absolute top-1 right-1">
								<CopyButton value={block.text} compact />
							</div>
						</div>
					);
				}
				if (block.type === "bullets") {
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
						<ul key={i} className="m-0 grid list-disc gap-1 pl-5">
							{block.items.map((item) => (
								<li key={item}>
									{handOff ? (
										<Spans spans={parseInline(item)} copyable />
									) : (
										<Line text={item} />
									)}
								</li>
							))}
						</ul>
					);
				}
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
					<div key={i} className="min-w-0">
						{handOff ? (
							<Spans spans={parseInline(block.text)} copyable />
						) : (
							<Line text={block.text} />
						)}
					</div>
				);
			})}
		</div>
	);
}
