import { errorMessage } from "@helm/core/errors";
import { fmt } from "@helm/core/i18n";
import { type T3Ask, t3CardState } from "@helm/core/thread-start";
import type { Item } from "@helm/core/view";
import { Link } from "@tanstack/react-router";
import {
	Check,
	Copy,
	ExternalLink,
	LoaderCircle,
	Plug,
	RotateCw,
	SquareTerminal,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button, buttonClass, Chip, cx, Icon } from "../../components/ui";
import { type HelmSnapshot, useHelmApi } from "../../lib/helm";
import { useI18n } from "../../lib/i18n";
import { CALLBACKS_ANCHOR } from "../settings/Connections";
import { markThreadOpened } from "./opened-threads";

/**
 * "Samen afmaken in T3" (designs/item/prepare-in-t3_final.md): asks the T3
 * task for an idle thread with the standard prompt, then copies the prompt
 * and opens the thread. Nothing is sent to an agent until Eric sends it.
 */
export function PrepareInT3({
	item,
	snapshot,
}: {
	item: Item;
	snapshot: HelmSnapshot;
}) {
	const { messages } = useI18n();
	const t = messages.t3;
	const api = useHelmApi();
	const titleId = useId();
	const start = snapshot.threadStarts[item.id] ?? null;
	const [asking, setAsking] = useState<T3Ask>(null);
	const [error, setError] = useState<string>();
	const [copied, setCopied] = useState(false);
	const [toast, setToast] = useState(false);
	const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
	useEffect(() => () => timers.current.forEach(clearTimeout), []);

	const state = t3CardState({
		item,
		start,
		connected: snapshot.t3Connected,
		online: true,
		asking,
	});
	if (state === "hidden") return null;
	const app = item.app ?? t.defaultApp;
	const preparing = state === "preparing";

	const prepare = () => {
		if (preparing) return;
		setAsking("sent");
		setError(undefined);
		api
			.prepareThread(item.id)
			// Busy until the live row shows this attempt: no idle frame between.
			.then((row) => setAsking(row.attempts))
			.catch((caught) => {
				setAsking(null);
				setError(
					errorMessage(messages, caught, messages.answered.actionFailed),
				);
			});
	};

	/** Copies the prompt; false when the browser refuses the clipboard. */
	const copy = async (prompt: string): Promise<boolean> => {
		try {
			if (!navigator.clipboard) return false;
			await navigator.clipboard.writeText(prompt);
		} catch {
			return false;
		}
		setCopied(true);
		timers.current.push(setTimeout(() => setCopied(false), 2000));
		return true;
	};

	const copyAndOpen = async (prompt: string, url: string) => {
		if (await copy(prompt)) {
			setToast(true);
			timers.current.push(setTimeout(() => setToast(false), 4000));
		}
		// The thread opens either way; the prompt stays in the preview.
		if (start?.thread) markThreadOpened(start.thread.id);
		window.location.assign(url);
	};

	const ready = state === "ready" && start?.thread && start.prompt;
	const title = ready ? t.readyTitle : t.title;
	const tile =
		state === "noConnection" ? (
			<Icon icon={Plug} size={16} />
		) : (
			<Icon icon={SquareTerminal} size={16} />
		);

	return (
		// biome-ignore lint/a11y/useSemanticElements: a card, not a form; the design asks for one labelled group
		<section
			role="group"
			aria-labelledby={titleId}
			data-testid="prepare-in-t3"
			data-state={state}
			className="grid gap-3 rounded-[12px] border border-line-2 bg-surface p-4"
		>
			<div className="flex items-start gap-3">
				<span
					className={cx(
						"grid size-[30px] shrink-0 place-items-center rounded-lg",
						ready || preparing
							? "bg-accent-soft text-accent-text"
							: "bg-surface-2 text-ink-2",
					)}
				>
					{tile}
				</span>
				<div className="grid min-w-0 flex-1 gap-0.5">
					<div className="flex items-center gap-2">
						<h3 id={titleId} className="m-0 text-sm font-semibold text-ink">
							{title}
						</h3>
						{ready ? <Chip tone="ok">{t.readyChip}</Chip> : null}
					</div>
					<p
						className="m-0 text-[13px] leading-5 text-ink-2"
						aria-live="polite"
					>
						{ready
							? fmt(t.readyBody, { app })
							: state === "preparing"
								? fmt(t.preparingBody, { app })
								: state === "noConnection"
									? t.noConnection
									: state === "failed"
										? null
										: fmt(t.idleBody, { app })}
						{state === "noConnection" ? (
							<>
								{" "}
								<Link
									to="/instellingen"
									search={{ tab: "connections" }}
									hash={CALLBACKS_ANCHOR}
									className="font-semibold text-accent-text"
								>
									{t.connect}
								</Link>
							</>
						) : null}
					</p>
				</div>
			</div>

			{state === "failed" ? (
				<p
					role="alert"
					className="m-0 rounded-[var(--radius-control)] border border-[color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] px-3 py-2 text-[13px] leading-5 text-ink"
				>
					<strong className="text-danger">{t.failedTitle}</strong>{" "}
					{t.failedBody}
				</p>
			) : null}

			{ready ? (
				<>
					<div className="relative overflow-hidden rounded-[var(--radius-control)] bg-surface-2 px-3 py-2">
						<p className="m-0 line-clamp-3 font-mono text-[12.5px] leading-5 whitespace-pre-line text-ink-2">
							{start.prompt}
						</p>
						{/* Three lines, then a fade (design state 3). */}
						<span
							aria-hidden="true"
							className="pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-gradient-to-b from-transparent to-surface-2"
						/>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<Button
							variant="accentOutline"
							data-t3-key
							aria-keyshortcuts="T"
							onClick={() =>
								void copyAndOpen(start.prompt ?? "", start.thread?.url ?? "")
							}
						>
							<Icon icon={ExternalLink} size={14} />
							{t.copyAndOpen}
							<Kbd />
						</Button>
						<Button
							variant="ghost"
							onClick={() => void copy(start.prompt ?? "")}
						>
							<Icon icon={copied ? Check : Copy} size={14} />
							{copied ? t.copied : t.copy}
						</Button>
					</div>
					{toast ? (
						<p
							role="status"
							data-testid="t3-toast"
							className="m-0 text-[13px] leading-5 text-ink-2"
						>
							<strong className="text-ink">{t.copiedToast}</strong>{" "}
							{t.copiedToastBody}
						</p>
					) : null}
				</>
			) : state === "noConnection" ? null : (
				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						className={buttonClass("secondary")}
						disabled={preparing || state === "offline"}
						data-t3-key
						aria-keyshortcuts="T"
						onClick={prepare}
					>
						<Icon
							icon={
								preparing
									? LoaderCircle
									: state === "failed"
										? RotateCw
										: SquareTerminal
							}
							size={14}
							className={preparing ? "animate-spin" : undefined}
						/>
						{preparing ? t.preparing : state === "failed" ? t.retry : t.prepare}
						{preparing ? null : <Kbd />}
					</button>
					{error ? (
						<span role="alert" className="text-[13px] text-danger">
							{error}
						</span>
					) : null}
				</div>
			)}
		</section>
	);
}

function Kbd() {
	return (
		<kbd className="ml-1 hidden rounded border border-line-2 px-1 font-mono text-[11px] leading-4 text-ink-3 sm:inline">
			T
		</kbd>
	);
}
