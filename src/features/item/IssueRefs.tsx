import { issueRefKey, issueRefs } from "@helm/core/issue-refs";
import {
	canPreview,
	previewKey,
	type RefPreview,
} from "@helm/core/ref-preview";
import { refLink } from "@helm/core/ref-url";
import type { Item } from "@helm/core/view";
import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Chip, Icon, SectionLabel } from "../../components/ui";
import { type HelmSnapshot, useHelmApi, usePreviewCache } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { RefPreviewPopover } from "./RefPreviewPopover";

type Previews = Record<string, RefPreview | null | undefined>;

/**
 * The previews of the open item's issues, through the session cache
 * (APP-1944), so Linear is read for this item only and not for every row.
 * `undefined` while one loads, `null` when Helm cannot read it.
 */
function useIssuePreviews(
	targets: readonly { kind: string; url: string }[],
): Previews {
	const api = useHelmApi();
	const cache = usePreviewCache();
	const keys = targets.map((ref) => `${ref.kind}\n${ref.url}`).join("\n\n");
	const [previews, setPreviews] = useState<Previews>(() =>
		Object.fromEntries(
			targets.map((ref) => [previewKey(ref), cache.peek(previewKey(ref))]),
		),
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `keys` names the targets
	useEffect(() => {
		let live = true;
		for (const ref of targets) {
			const key = previewKey(ref);
			cache
				.read(key, () => api.refPreview({ kind: ref.kind, url: ref.url }))
				.then(
					(value) => value,
					() => null,
				)
				.then((value) => {
					if (live) setPreviews((all) => ({ ...all, [key]: value }));
				});
		}
		return () => {
			live = false;
		};
	}, [api, cache, keys]);
	return previews;
}

/**
 * The Issues block under the question (APP-1993): every linked issue with
 * key, title and status. A row opens the link preview; each row keeps its
 * height while the title loads, so the answer buttons never move. When Helm
 * cannot read an issue, its key and link stay.
 */
export function IssueRefs({
	item,
	snapshot,
}: {
	item: Item;
	snapshot: HelmSnapshot;
}) {
	const { messages } = useI18n();
	const t = messages.issueRefs;
	const refs = issueRefs(item.refs).map((ref) => {
		const link = refLink(ref);
		return {
			ref,
			link,
			// Read with the link the row opens, so the popover finds the same
			// cache entry.
			target: { kind: ref.kind, url: link?.url ?? ref.url },
			preview: link?.opens === "web" && canPreview(ref, snapshot.connections),
		};
	});
	const previews = useIssuePreviews(
		refs.filter((row) => row.preview).map((row) => row.target),
	);
	const [previewing, setPreviewing] = useState<string | null>(null);
	const closePreview = useCallback(() => setPreviewing(null), []);
	if (refs.length === 0) return null;
	return (
		<section className="grid gap-2" aria-label={t.heading}>
			<SectionLabel>{t.heading}</SectionLabel>
			<ul className="m-0 grid list-none divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface p-0 [&>li:first-child>:first-child]:rounded-t-[var(--radius-card)] [&>li:last-child>:first-child]:rounded-b-[var(--radius-card)]">
				{refs.map(({ ref, link, target, preview }) => {
					const read = preview ? previews[previewKey(target)] : null;
					const loaded = read?.kind === "issue" ? read : undefined;
					const state = loaded?.state ?? ref.state;
					const rowKey = issueRefKey(ref);
					const body = (
						<span className="grid min-w-0 flex-1 gap-0.5">
							<span className="flex min-w-0 items-center gap-2">
								<span className="font-mono text-[12.5px] font-medium text-ink">
									{ref.externalId}
								</span>
								{state ? (
									<Chip
										tone={
											loaded?.stateType === "started" ? "accent" : "neutral"
										}
									>
										{state}
									</Chip>
								) : null}
							</span>
							<span className="block h-5 truncate text-[13.5px] leading-5">
								{loaded ? (
									<span className="text-ink">{loaded.title}</span>
								) : read === undefined ? (
									<span
										aria-hidden="true"
										className="mt-1 block h-3 w-48 max-w-full rounded bg-surface-3"
									/>
								) : (
									<span className="text-ink-3">
										{messages.providers[ref.provider]}
										{preview ? ` · ${t.unread}` : ""}
									</span>
								)}
							</span>
						</span>
					);
					return (
						<li key={rowKey} className="relative">
							{link ? (
								<a
									href={link.url}
									target={link.opens === "web" ? "_blank" : undefined}
									rel="noreferrer"
									aria-haspopup={preview ? "dialog" : undefined}
									aria-expanded={preview ? previewing === rowKey : undefined}
									onClick={(event) => {
										if (
											!preview ||
											event.metaKey ||
											event.ctrlKey ||
											event.shiftKey ||
											event.altKey ||
											event.button !== 0
										)
											return;
										event.preventDefault();
										setPreviewing((open) => (open === rowKey ? null : rowKey));
									}}
									className="flex items-center gap-3 px-4 py-2.5 text-sm text-ink no-underline hover:bg-surface-2"
								>
									{body}
									<Icon
										icon={ExternalLink}
										size={14}
										className="shrink-0 text-ink-3"
									/>
								</a>
							) : (
								<div className="flex items-center gap-3 px-4 py-2.5 text-sm text-ink">
									{body}
								</div>
							)}
							{preview && link && previewing === rowKey ? (
								<RefPreviewPopover
									preview={{
										kind: ref.kind,
										url: link.url,
										externalId: ref.externalId,
										state: ref.state,
									}}
									onClose={closePreview}
								/>
							) : null}
						</li>
					);
				})}
			</ul>
		</section>
	);
}
