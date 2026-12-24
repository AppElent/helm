import { webUrl } from "./ref-url.ts";

/**
 * Shared safe Markdown and visual-preview parser for Helm item cards (web + iOS).
 * Never interprets HTML; every URL is validated through `webUrl` (http/https only).
 */

export type InlineSpan =
	| { type: "text"; text: string }
	| { type: "code"; text: string }
	| { type: "bold"; text: string }
	| { type: "link"; label: string; url: string };

export type RichBlock =
	| { type: "heading"; level: 2 | 3; text: string }
	| { type: "image"; alt: string; url: string }
	/** `start` is the first step's number when it is not 1 (a list resumed after a code block). */
	| { type: "steps"; items: string[]; start?: number }
	| { type: "bullets"; items: string[] }
	| { type: "code"; text: string }
	| { type: "text"; text: string };

export type ImagePreview = { alt: string; url: string };
export type DesignPreviewLink = { label: string; url: string };

const IMAGE_LINE = /^!\[([^\]]*)\]\((\S+?)\)$/;
const HEADING_LINE = /^(#{2,3})\s+(.+)$/;
/**
 * A fence line: up to three spaces, three or more backticks or tildes, then
 * an optional info string (CommonMark). Four spaces is not a fence.
 */
const FENCE_LINE = /^( {0,3})(`{3,}|~{3,})(.*)$/;

/** An open code fence: its marker and the indent its lines lose. */
export type Fence = { marker: string; indent: number };

/** The fence a line opens, or undefined. A backtick fence's info has no backtick. */
export function openingFence(line: string): Fence | undefined {
	const match = line.match(FENCE_LINE);
	if (match?.[1] === undefined || !match[2]) return undefined;
	if (match[2].startsWith("`") && match[3]?.includes("`")) return undefined;
	return { marker: match[2], indent: match[1].length };
}

/** Whether a line closes `fence`: the same character, as long or longer, nothing after it. */
export function closesFence(line: string, fence: Fence): boolean {
	const trimmed = line.trim();
	return (
		/^ {0,3}\S/.test(line) &&
		trimmed.length >= fence.marker.length &&
		trimmed.split("").every((char) => char === fence.marker[0])
	);
}

/** A code line without the fence's own indent, as CommonMark strips it. */
function codeLine(line: string, fence: Fence): string {
	const lead = line.length - line.trimStart().length;
	return line.slice(Math.min(lead, fence.indent)).trimEnd();
}

/** A code block's lines without their blank edges. */
function codeText(lines: string[]): string {
	let start = 0;
	let end = lines.length;
	while (start < end && !lines[start]?.trim()) start++;
	while (end > start && !lines[end - 1]?.trim()) end--;
	return lines.slice(start, end).join("\n");
}

const IMAGE_URL_EXT = /\.(?:png|jpe?g|webp|gif)(?:[?#].*)?$/i;
const DESIGN_PREVIEW_URL =
	/claude\.ai\/artifact\/|\/designs\/|\.html(?:[?#].*)?$/i;

/** Parses inline `code`, `**bold**`, and `[label](https://...)` spans safely. */
/** Inline spans, in order: backtick code first (literal), then bold, then markdown links. */
const INLINE_SPAN =
	/`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

export function parseInline(text: string): InlineSpan[] {
	const spans: InlineSpan[] = [];
	let cursor = 0;
	for (const match of text.matchAll(INLINE_SPAN)) {
		const index = match.index ?? 0;
		if (index > cursor) {
			spans.push({ type: "text", text: text.slice(cursor, index) });
		}
		if (match[1] !== undefined) {
			spans.push({ type: "code", text: match[1] });
		} else if (match[2] !== undefined) {
			spans.push({ type: "bold", text: match[2] });
		} else if (match[3] !== undefined && match[4] !== undefined) {
			const safe = webUrl(match[4]);
			if (safe) {
				spans.push({ type: "link", label: match[3], url: safe });
			} else {
				spans.push({ type: "text", text: match[0] });
			}
		}
		cursor = index + match[0].length;
	}
	if (cursor < text.length) {
		spans.push({ type: "text", text: text.slice(cursor) });
	}
	return spans.length > 0 ? spans : [{ type: "text", text }];
}

/** Longer values than this get their own copy block instead of a chip. */
export const LONG_VALUE = 32;

/**
 * A step in reading order: runs of sentence, with short values as inline
 * code, and a copy block for each long value at the place it is named
 * (APP-1941). In a hand-off step a run that is only punctuation or space is
 * dropped, and so is the punctuation a run starts with right after a copy
 * row. With `keepSeparators` (any other text, APP-1995) every non-empty run
 * stays, so an `&&` between two commands is still read, except a final run
 * of only sentence punctuation right after a copy row: a sentence's closing
 * "." never sits alone under it (APP-2013).
 */
export type StepPart =
	| { type: "line"; spans: InlineSpan[] }
	| { type: "copy"; text: string };

export function stepParts(
	text: string,
	{ keepSeparators = false }: { keepSeparators?: boolean } = {},
): StepPart[] {
	const parts: StepPart[] = [];
	let run: InlineSpan[] = [];
	const endRun = (last = false) => {
		const spans = trimSpans(run);
		run = [];
		const afterCopy = parts[parts.length - 1]?.type === "copy";
		const first = spans[0];
		if (keepSeparators) {
			// A sentence's closing "." never sits alone under a copy row (APP-2013);
			// a separator or suffix such as `!=`, `??`, `:443` or `)` stays.
			const lonePunctuation =
				last &&
				afterCopy &&
				spans.length === 1 &&
				first?.type === "text" &&
				/^[.,;:!?]+$/.test(first.text);
			if (spans.length > 0 && !lonePunctuation)
				parts.push({ type: "line", spans });
			return;
		}
		// A run after a copy row starts a new line: no leading ", ".
		if (afterCopy && first?.type === "text") {
			first.text = first.text.replace(/^[,.;:!?)]+\s*/, "");
			if (!first.text) spans.shift();
		}
		if (
			spans.some(
				(span) => span.type !== "text" || /[\p{L}\p{N}]/u.test(span.text),
			)
		)
			parts.push({ type: "line", spans });
	};
	for (const span of parseInline(text)) {
		if (span.type === "code" && span.text.length > LONG_VALUE) {
			endRun();
			parts.push({ type: "copy", text: span.text });
		} else run.push(span);
	}
	endRun(true);
	return parts;
}

/** A run without the space at its edges. */
function trimSpans(spans: InlineSpan[]): InlineSpan[] {
	const out = spans.map((span) => ({ ...span }));
	const first = out[0];
	if (first?.type === "text") first.text = first.text.trimStart();
	const last = out[out.length - 1];
	if (last?.type === "text") last.text = last.text.trimEnd();
	return out.filter((span) => span.type !== "text" || span.text);
}

/**
 * Parses block-level Markdown into headings, images, steps, bullets, code
 * blocks and paragraphs. A fenced block (``` or ~~~) keeps its lines as
 * written, indentation included; one never closed runs to the end.
 */
export function parseRichBlocks(source: string): RichBlock[] {
	const blocks: RichBlock[] = [];
	let fence: Fence | undefined;
	let code: string[] = [];
	const endCode = () => {
		const text = codeText(code);
		if (text) blocks.push({ type: "code", text });
		fence = undefined;
		code = [];
	};
	for (const raw of source.split(/\r?\n/)) {
		if (fence) {
			if (closesFence(raw, fence)) endCode();
			else code.push(codeLine(raw, fence));
			continue;
		}
		fence = openingFence(raw);
		if (fence) continue;
		const line = raw.trim();
		if (!line) continue;
		const image = line.match(IMAGE_LINE);
		if (image?.[2]) {
			const safe = webUrl(image[2]);
			if (safe) {
				blocks.push({
					type: "image",
					alt: image[1]?.trim() ?? "",
					url: safe,
				});
				continue;
			}
		}
		const heading = line.match(HEADING_LINE);
		if (heading?.[1] && heading[2]) {
			blocks.push({
				type: "heading",
				level: heading[1].length === 2 ? 2 : 3,
				text: heading[2].trim(),
			});
			continue;
		}
		const step = line.match(/^(\d+)[.)]\s+(.*)$/);
		const bullet = line.match(/^[-*]\s+(.*)$/);
		const last = blocks[blocks.length - 1];
		if (step?.[1] !== undefined && step[2] !== undefined) {
			if (last?.type === "steps") last.items.push(step[2]);
			else {
				const start = Number(step[1]);
				blocks.push(
					start > 1
						? { type: "steps", items: [step[2]], start }
						: { type: "steps", items: [step[2]] },
				);
			}
		} else if (bullet?.[1] !== undefined) {
			if (last?.type === "bullets") last.items.push(bullet[1]);
			else blocks.push({ type: "bullets", items: [bullet[1]] });
		} else {
			blocks.push({ type: "text", text: line });
		}
	}
	if (fence) endCode();
	return blocks;
}

/**
 * A Claude Code plan as Helm stores it (APP-1170): `#` headings become the
 * `##` and `###` that `parseRichBlocks` reads. Code fences stay, with every
 * line inside them as written, so the plan's code keeps its indentation
 * (APP-1899). Nothing else of the plan changes.
 */
export function planDetails(markdown: string): string {
	const lines: string[] = [];
	let fence: Fence | undefined;
	for (const raw of markdown.replace(/\r\n?/g, "\n").split("\n")) {
		if (fence) {
			if (closesFence(raw, fence)) fence = undefined;
			lines.push(raw);
			continue;
		}
		fence = openingFence(raw);
		if (fence) {
			lines.push(raw);
			continue;
		}
		const heading = raw.match(/^\s*(#{1,6})\s+(.*)$/);
		if (heading?.[1] && heading[2] !== undefined) {
			lines.push(`${heading[1].length <= 2 ? "##" : "###"} ${heading[2]}`);
			continue;
		}
		lines.push(raw);
	}
	return lines.join("\n").trim();
}

/**
 * Extracts inline screenshots (`![alt](url)` in details or image URLs in links)
 * and visual design links so Helm can render previews above the answer buttons.
 */
export function extractVisualPreviews(item: {
	kind?: string;
	details?: string;
	links?: readonly { label: string; url: string }[];
	refs?: readonly { kind: string; url?: string; externalId?: string }[];
}): { images: ImagePreview[]; designLinks: DesignPreviewLink[] } {
	const images: ImagePreview[] = [];
	const seenImages = new Set<string>();
	const addImage = (alt: string, rawUrl: string | undefined) => {
		if (!rawUrl) return;
		const url = webUrl(rawUrl);
		if (!url || seenImages.has(url)) return;
		seenImages.add(url);
		images.push({ alt: alt.trim(), url });
	};

	if (item.details) {
		for (const block of parseRichBlocks(item.details)) {
			if (block.type === "image") addImage(block.alt, block.url);
		}
	}
	for (const link of item.links ?? []) {
		if (IMAGE_URL_EXT.test(link.url)) addImage(link.label, link.url);
	}

	const designLinks: DesignPreviewLink[] = [];
	const seenDesign = new Set<string>();
	const addDesignLink = (label: string, rawUrl: string | undefined) => {
		if (!rawUrl) return;
		const url = webUrl(rawUrl);
		if (!url || seenImages.has(url) || seenDesign.has(url)) return;
		seenDesign.add(url);
		designLinks.push({ label: label.trim(), url });
	};

	for (const ref of item.refs ?? []) {
		if (ref.kind === "design" && ref.url) {
			addDesignLink(ref.externalId ?? "", ref.url);
		}
	}
	for (const link of item.links ?? []) {
		if (
			!IMAGE_URL_EXT.test(link.url) &&
			(item.kind === "design" || DESIGN_PREVIEW_URL.test(link.url))
		) {
			addDesignLink(link.label, link.url);
		}
	}

	return { images, designLinks };
}

/**
 * The images an item's viewer steps through (APP-1836): inline screenshots
 * in the details, then image links, without duplicates, in the order
 * `extractVisualPreviews` gives them, so the viewer and the previews agree.
 */
export function itemImages(
	item: Parameters<typeof extractVisualPreviews>[0],
): ImagePreview[] {
	return extractVisualPreviews(item).images;
}

/** Where the viewer opens for a clicked image: its place in `images`, or the first. */
export function imageIndex(
	images: readonly ImagePreview[],
	url: string,
): number {
	return Math.max(
		0,
		images.findIndex((image) => image.url === url),
	);
}

/**
 * The image after moving `delta` places from `index` among `count`: it
 * stops at the first and the last, so the ends never wrap.
 */
export function stepImage(index: number, delta: number, count: number): number {
	if (count <= 0) return 0;
	return Math.min(count - 1, Math.max(0, index + delta));
}

/**
 * Concise summary shown above the answer buttons. Uses `summary` when provided,
 * otherwise falls back to the first readable paragraph(s) of `details` (excluding
 * hands items, which render numbered steps directly).
 */
export function leadSummary(
	summary: string | undefined,
	details: string | undefined,
	kind?: string,
): { text: string; fromDetails: boolean } | undefined {
	const trimmed = summary?.trim();
	if (trimmed) return { text: trimmed, fromDetails: false };
	// Hands steps and Claude Code prompts show their details whole instead.
	if (
		!details?.trim() ||
		kind === "hands" ||
		kind === "plan" ||
		kind === "permission"
	)
		return undefined;
	const parts: string[] = [];
	let length = 0;
	for (const block of parseRichBlocks(details)) {
		if (block.type !== "text") continue;
		parts.push(block.text);
		length += block.text.length;
		if (parts.length >= 2 || length >= 280) break;
	}
	if (parts.length === 0) return undefined;
	const combined = parts.join("\n\n");
	return {
		text: combined.length > 420 ? `${excerpt(combined, 417)}…` : combined,
		fromDetails: true,
	};
}

/**
 * The first `max` characters, ending before a code span the cut would split,
 * with the same span boundaries `parseInline` reads. A long bold run or link
 * may be cut: it still reads, while half a command is wrong to copy.
 */
function excerpt(text: string, max: number): string {
	let end = max;
	for (const match of text.matchAll(INLINE_SPAN)) {
		const index = match.index ?? 0;
		if (index >= max) break;
		if (match[1] !== undefined && index + match[0].length > max) {
			end = index;
			break;
		}
	}
	return text.slice(0, end).trimEnd();
}
