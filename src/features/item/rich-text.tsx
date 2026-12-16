import { Fragment, type ReactNode } from "react";
import { CopyField } from "../../components/ui";

/**
 * The little markdown an agent writes in an item: `code`, "- " bullets and
 * "1. " steps. A step's code becomes a copy row (designs/helm_final.md, "Met
 * de hand"). Anything else is a paragraph. No HTML is ever interpreted.
 */
export function InlineText({ text }: { text: string }) {
	const parts = text.split(/(`[^`]+`)/g);
	return (
		<>
			{parts.map((part, i) =>
				part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
					<code
						// biome-ignore lint/suspicious/noArrayIndexKey: static split of one string
						key={i}
						className="rounded bg-surface-2 px-1 py-px font-mono text-[0.92em]"
					>
						{part.slice(1, -1)}
					</code>
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: static split of one string
					<Fragment key={i}>{part}</Fragment>
				),
			)}
		</>
	);
}

type Block =
	| { type: "steps"; items: string[] }
	| { type: "bullets"; items: string[] }
	| { type: "text"; text: string };

export function parseBlocks(source: string): Block[] {
	const blocks: Block[] = [];
	for (const raw of source.split("\n")) {
		const line = raw.trim();
		if (!line) continue;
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
	return blocks;
}

/** A step: its text, and each `code` in it as its own copy row. */
function Step({ text }: { text: string }) {
	const codes = [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
	const prose = text
		.replace(/`[^`]+`/g, "")
		.replace(/:\s*$/, ":")
		.trim();
	return (
		<div className="grid min-w-0 gap-2">
			{prose ? <span>{prose}</span> : null}
			{codes.map((code) => (
				<CopyField key={code} value={code} />
			))}
		</div>
	);
}

export function RichText({ source }: { source: string }): ReactNode {
	return (
		<div className="grid gap-3 text-sm leading-6 text-ink">
			{parseBlocks(source).map((block, i) => {
				if (block.type === "steps") {
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
						<ol key={i} className="m-0 grid list-none gap-3 p-0">
							{block.items.map((item, n) => (
								<li key={item} className="flex gap-3">
									<span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-semibold text-ink-2">
										{n + 1}
									</span>
									<Step text={item} />
								</li>
							))}
						</ol>
					);
				}
				if (block.type === "bullets") {
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
						<ul key={i} className="m-0 grid list-disc gap-1 pl-5">
							{block.items.map((item) => (
								<li key={item}>
									<InlineText text={item} />
								</li>
							))}
						</ul>
					);
				}
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: blocks of one static text
					<p key={i} className="m-0">
						<InlineText text={block.text} />
					</p>
				);
			})}
		</div>
	);
}
