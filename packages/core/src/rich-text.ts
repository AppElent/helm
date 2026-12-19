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
	| { type: "steps"; items: string[] }
	| { type: "bullets"; items: string[] }
	| { type: "code"; text: string }
	| { type: "text"; text: string };

export type ImagePreview = { alt: string; url: string };
export type DesignPreviewLink = { label: string; url: string };

const IMAGE_LINE = /^!\[([^\]]*)\]\((\S+?)\)$/;
const HEADING_LINE = /^(#{2,3})\s+(.+)$/;
/** A fence line: three or more backticks or tildes, then an optional info string. */
const FENCE_LINE = /^\s*(`{3,}|~{3,})(.*)$/;

/** The fence a line opens, or undefined. A backtick fence's info has no backtick. */
function openingFence(line: string): string | undefined {
	const match = line.match(FENCE_LINE);
	if (!match?.[1]) return undefined;
	if (match[1].startsWith("`") && match[2]?.includes("`")) return undefined;
	return match[1];
}

/** Whether a line closes a fence opened with `fence`: as long or longer, nothing after it. */
function closesFence(line: string, fence: string): boolean {
	const trimmed = line.trim();
	return (
		trimmed.length >= fence.length &&
		trimmed.split("").every((char) => char === fence[0])
	);
}

/** A code block's lines without their shared indentation or blank edges. */
function codeText(lines: string[]): string {
	let start = 0;
	let end = lines.length;
	while (start < end && !lines[start]?.trim()) start++;
	while (end > start && !lines[end - 1]?.trim()) end--;
	const body = lines.slice(start, end).map((line) => line.trimEnd());
	const indent = Math.min(
		...body
			.filter((line) => line.trim())
			.map((line) => line.length - line.trimStart().length),
	);
	return body.map((line) => line.slice(indent)).join("\n");
}

const IMAGE_URL_EXT = /\.(?:png|jpe?g|webp|gif)(?:[?#].*)?$/i;
const DESIGN_PREVIEW_URL =
	/claude\.ai\/artifact\/|\/designs\/|\.html(?:[?#].*)?$/i;

/** Parses inline `code`, `**bold**`, and `[label](https://...)` spans safely. */
export function parseInline(text: string): InlineSpan[] {
	const spans: InlineSpan[] = [];
	// Order matters: backtick code first (literal), then bold, then markdown links.
	const pattern =
		/`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
	let cursor = 0;
	for (const match of text.matchAll(pattern)) {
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

/**
 * Parses block-level Markdown into headings, images, steps, bullets, code
 * blocks and paragraphs. A fenced block (``` or ~~~) keeps its lines as
 * written, indentation included; one never closed runs to the end.
 */
export function parseRichBlocks(source: string): RichBlock[] {
	const blocks: RichBlock[] = [];
	let fence: string | undefined;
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
			else code.push(raw.replace(/\t/g, "    "));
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
		const step = line.match(/^\d+[.)]\s+(.*)$/);
		const bullet = line.match(/^[-*]\s+(.*)$/);
		const last = blocks[blocks.length - 1];
		if (step?.[1] !== undefined) {
			if (last?.type === "steps") last.items.push(step[1]);
			else blocks.push({ type: "steps", items: [step[1]] });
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
	let fence: string | undefined;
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
		text:
			combined.length > 420 ? `${combined.slice(0, 417).trimEnd()}…` : combined,
		fromDetails: true,
	};
}
