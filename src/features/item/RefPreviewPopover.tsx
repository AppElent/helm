import { fmt } from "@helm/core/i18n";
import {
	previewKey,
	previewTarget,
	type RefPreview,
} from "@helm/core/ref-preview";
import { ExternalLink } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { buttonClass, Chip, CopyButton, cx, Icon } from "../../components/ui";
import { useHelmApi, usePreviewCache } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";

export type PreviewRef = {
	kind: string;
	url: string;
	externalId: string;
	state?: string;
};

/**
 * The link preview popover under a Links row (APP-1944,
 * designs/item/link-preview_round1.html): what a Linear issue or GitHub PR is,
 * with one button to open it in a new tab. Enter opens, Esc or a click outside
 * closes; the global shortcuts pause while it is open. When Helm cannot read the link it shows only the open button, a real
 * link, so the browser never blocks it as a pop-up.
 */
export function RefPreviewPopover({
	preview: ref,
	onClose,
}: {
	preview: PreviewRef;
	onClose: () => void;
}) {
	const { messages } = useI18n();
	const t = messages.refPreview;
	const api = useHelmApi();
	const cache = usePreviewCache();
	const key = previewKey(ref);
	const [preview, setPreview] = useState<RefPreview | null | undefined>(() =>
		cache.peek(key),
	);
	const box = useRef<HTMLDivElement>(null);
	const openButton = useRef<HTMLAnchorElement>(null);
	const provider =
		previewTarget(ref)?.provider === "github" ? "GitHub" : "Linear";

	useEffect(() => {
		let live = true;
		cache
			.read(key, () => api.refPreview({ kind: ref.kind, url: ref.url }))
			.then(
				(value) => live && setPreview(value),
				() => live && setPreview(null),
			);
		return () => {
			live = false;
		};
	}, [api, cache, key, ref.kind, ref.url]);

	useEffect(() => {
		// The row link that opened it: it toggles the popover itself, and it
		// gets focus back on close unless the user clicked somewhere else.
		const opener =
			box.current?.parentElement?.querySelector<HTMLElement>(":scope > a") ??
			null;
		openButton.current?.focus();
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			// Consumed, so the page's Esc (back to the list) does not also run:
			// the popover may be gone before the shortcut listener checks it.
			event.preventDefault();
			onClose();
		};
		const onDown = (event: MouseEvent) => {
			const target = event.target as Node;
			if (box.current?.contains(target) || opener?.contains(target)) return;
			onClose();
		};
		document.addEventListener("keydown", onKey);
		document.addEventListener("mousedown", onDown);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("mousedown", onDown);
			const focus = document.activeElement;
			if (!focus || focus === document.body) opener?.focus();
		};
	}, [onClose]);

	const loading = <span className="h-3 w-20 rounded bg-surface-3" />;
	const rows: [string, ReactNode][] =
		preview?.kind === "pr"
			? [
					[
						t.status,
						<Chip key="s" tone={preview.state === "open" ? "ok" : "neutral"}>
							{t.prStates[preview.state]}
						</Chip>,
					],
					...(preview.checks
						? ([
								[
									t.checks,
									<Chip
										key="c"
										tone={
											preview.checks === "passing"
												? "ok"
												: preview.checks === "failing"
													? "danger"
													: "neutral"
										}
									>
										{t.checkStates[preview.checks]}
									</Chip>,
								],
							] as [string, ReactNode][])
						: []),
					...(preview.review
						? ([[t.review, t.reviewStates[preview.review]]] as [
								string,
								ReactNode,
							][])
						: []),
					[
						t.commit,
						<span key="h" className="font-mono text-[12.5px]">
							{preview.headSha.slice(0, 7)}
						</span>,
					],
				]
			: preview === null
				? []
				: [
						[
							t.status,
							preview?.state || ref.state ? (
								<Chip
									key="s"
									tone={preview?.stateType === "started" ? "accent" : "neutral"}
								>
									{preview?.state ?? ref.state}
								</Chip>
							) : (
								loading
							),
						],
						[
							t.assignee,
							preview ? (preview.assignee ?? t.unassigned) : loading,
						],
						...(preview && !preview.project
							? []
							: ([[t.project, preview?.project ?? loading]] as [
									string,
									ReactNode,
								][])),
						[
							t.priority,
							preview
								? (t.priorities[preview.priority] ?? t.priorities[0])
								: loading,
						],
					];

	const heading =
		preview?.kind === "pr"
			? `${preview.repo} #${preview.number} · GitHub`
			: preview?.kind === "issue"
				? `${preview.key} · Linear`
				: `${ref.externalId} · ${provider}`;
	// The link as the item has it, so a PR's /files or a comment anchor
	// survives; the preview's canonical URL would drop it.
	const url = ref.url;

	return (
		<div
			ref={box}
			role="dialog"
			aria-label={heading}
			data-shortcuts-off
			className="absolute top-full right-2 left-2 z-30 mt-1 grid gap-3 rounded-[var(--radius-panel)] border border-line-2 bg-surface p-3.5 shadow-[0_16px_40px_rgba(0,0,0,.35)] sm:left-auto sm:w-[340px]"
		>
			<div className="grid gap-0.5">
				<span className="font-mono text-xs text-ink-2">{heading}</span>
				{preview !== null ? (
					<span className="text-[15px] leading-snug font-semibold text-ink">
						{preview?.title ?? (
							<span className="block h-4 w-48 rounded bg-surface-3" />
						)}
					</span>
				) : null}
			</div>
			{rows.length > 0 ? (
				<dl className="m-0 grid divide-y divide-line overflow-hidden rounded-[var(--radius-card)] bg-surface-2">
					{rows.map(([label, value]) => (
						<div
							key={label}
							className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]"
						>
							<dt className="text-ink-2">{label}</dt>
							<dd className="m-0 text-right text-ink">{value}</dd>
						</div>
					))}
				</dl>
			) : null}
			<div className="flex gap-2">
				<a
					ref={openButton}
					href={url}
					target="_blank"
					rel="noreferrer"
					onClick={onClose}
					className={cx(buttonClass("primary", "md"), "flex-1 no-underline")}
				>
					{fmt(t.openIn, { provider })}
					<Icon icon={ExternalLink} size={14} />
				</a>
				<CopyButton value={url} label={t.copyLink} />
			</div>
			<span className="font-mono text-[11px] text-ink-3 pointer-coarse:hidden">
				{t.keys}
			</span>
		</div>
	);
}
