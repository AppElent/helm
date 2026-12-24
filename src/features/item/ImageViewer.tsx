import { fmt } from "@helm/core/i18n";
import { type ImagePreview, imageIndex, stepImage } from "@helm/core/rich-text";
import {
	ChevronLeft,
	ChevronRight,
	ExternalLink,
	ImageOff,
	X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cx, Icon } from "../../components/ui";
import { useI18n } from "../../lib/i18n";

/**
 * The item's images in one viewer (APP-1836): it opens at the clicked image,
 * ← and → (or the side buttons) step through the item's images in the order
 * `itemImages` gives, without wrapping, and Esc, the close button or a click
 * beside the image closes it. A native modal dialog traps focus and pauses
 * the app's shortcuts; on close, focus goes back to the clicked image. The
 * image loads with a plain `<img>`, as it does inline, so a GitHub image
 * that needs your sign-in still shows.
 */
export function ImageViewer({
	images,
	index,
	onIndex,
	onClose,
}: {
	images: readonly ImagePreview[];
	/** The open image, or null when the viewer is closed. */
	index: number | null;
	onIndex: (index: number) => void;
	onClose: () => void;
}) {
	const { messages } = useI18n();
	const ref = useRef<HTMLDialogElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const closeRef = useRef<HTMLButtonElement>(null);
	const prevRef = useRef<HTMLButtonElement>(null);
	const nextRef = useRef<HTMLButtonElement>(null);
	const titleId = useId();
	const open = index !== null && images.length > 0;
	// The item lost all its images while the viewer was open: close it for
	// good, so it does not come back by itself when images return.
	const emptied = index !== null && images.length === 0;
	useEffect(() => {
		if (emptied) onClose();
	}, [emptied, onClose]);
	const current = open ? Math.min(index, images.length - 1) : 0;
	const image = images[current];
	const count = images.length;
	const [failed, setFailed] = useState<string | null>(null);

	useEffect(() => {
		const dialog = ref.current;
		if (!dialog) return;
		if (open && !dialog.open) {
			// A new opening starts fresh: an image that failed before may load now.
			setFailed(null);
			dialog.showModal?.();
			// The dialog focuses its first control (Open original); a modal
			// starts on its close button.
			closeRef.current?.focus();
		}
		if (!open && dialog.open) dialog.close();
	}, [open]);

	// Stepping to an end disables the focused side button, and stepping away
	// from a failed image removes its link; either drops focus to the page.
	// Keep it on a control in the viewer instead. This runs after every
	// render, since a step, a failed image or new images can each cause it.
	useEffect(() => {
		const dialog = ref.current;
		if (!open || !dialog?.open) return;
		const active = document.activeElement;
		const lost =
			!active ||
			!dialog.contains(active) ||
			(active instanceof HTMLButtonElement && active.disabled);
		if (!lost) return;
		const next = [nextRef.current, prevRef.current, closeRef.current].find(
			(control) => control && !control.disabled,
		);
		next?.focus();
	});

	const step = useCallback(
		(delta: number) => onIndex(stepImage(current, delta, count)),
		[current, count, onIndex],
	);

	const label = image?.alt || messages.item.preview;
	const position = fmt(messages.item.imagePosition, {
		index: current + 1,
		count,
	});
	const sideButton =
		"absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white transition-[background-color,opacity] hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:pointer-events-none disabled:opacity-0";
	const barButton =
		"grid size-10 place-items-center rounded-full text-white/90 hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white";

	return (
		<dialog
			ref={ref}
			aria-labelledby={titleId}
			data-image-viewer
			onCancel={(event) => {
				event.preventDefault();
				onClose();
			}}
			onClick={(event) => {
				// A click beside the image closes the viewer; the keyboard has Esc.
				if (event.target === stageRef.current || event.target === ref.current)
					onClose();
			}}
			onKeyDown={(event) => {
				if (event.key === "ArrowLeft") {
					event.preventDefault();
					step(-1);
				} else if (event.key === "ArrowRight") {
					event.preventDefault();
					step(1);
				}
			}}
			className="m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-neutral-950 p-0 text-white backdrop:bg-black"
		>
			{open && image ? (
				<div className="grid h-full grid-rows-[auto_minmax(0,1fr)_auto]">
					<header className="flex min-w-0 items-center gap-3 px-4 py-2 sm:px-6">
						<div className="grid min-w-0 flex-1">
							<h2 id={titleId} className="m-0 truncate text-sm font-semibold">
								{label}
							</h2>
							{count > 1 ? (
								<p className="m-0 text-[12px] text-white/70" aria-live="polite">
									{position}
								</p>
							) : null}
						</div>
						<a
							href={image.url}
							target="_blank"
							rel="noreferrer"
							title={messages.item.openOriginal}
							aria-label={messages.item.openOriginal}
							className={barButton}
						>
							<Icon icon={ExternalLink} size={18} />
						</a>
						<button
							type="button"
							ref={closeRef}
							onClick={onClose}
							title={messages.item.closeViewer}
							aria-label={messages.item.closeViewer}
							className={barButton}
						>
							<Icon icon={X} size={20} />
						</button>
					</header>
					<div
						ref={stageRef}
						className="relative grid min-h-0 place-items-center px-4 sm:px-16"
					>
						{failed === image.url ? (
							<div className="grid max-w-sm justify-items-center gap-3 rounded-[var(--radius-card)] bg-white/10 px-6 py-5 text-center text-sm">
								<Icon icon={ImageOff} size={28} />
								<p className="m-0">{messages.item.imageFailed}</p>
								<a
									href={image.url}
									target="_blank"
									rel="noreferrer"
									className="inline-flex items-center gap-1.5 font-semibold text-white underline underline-offset-2"
								>
									{messages.item.openOriginal}
									<Icon icon={ExternalLink} size={14} />
								</a>
							</div>
						) : (
							<img
								key={image.url}
								src={image.url}
								alt={label}
								onError={() => setFailed(image.url)}
								className="max-h-full max-w-full object-contain"
							/>
						)}
						{count > 1 ? (
							<>
								<button
									type="button"
									ref={prevRef}
									onClick={() => step(-1)}
									disabled={current === 0}
									aria-label={messages.item.previousImage}
									title={messages.item.previousImage}
									className={cx(sideButton, "left-2 sm:left-4")}
								>
									<Icon icon={ChevronLeft} size={24} />
								</button>
								<button
									type="button"
									ref={nextRef}
									onClick={() => step(1)}
									disabled={current === count - 1}
									aria-label={messages.item.nextImage}
									title={messages.item.nextImage}
									className={cx(sideButton, "right-2 sm:right-4")}
								>
									<Icon icon={ChevronRight} size={24} />
								</button>
							</>
						) : null}
					</div>
					<footer className="flex min-h-10 items-center justify-center px-4 py-2 text-[12px] text-white/70">
						{count > 1 ? (
							<span className="hidden [@media(hover:hover)]:inline">
								{messages.item.imageKeys}
							</span>
						) : null}
					</footer>
				</div>
			) : null}
		</dialog>
	);
}

/**
 * The viewer's state for one item: `show` opens it at a clicked image and
 * remembers the element that opened it, so closing gives focus back there.
 */
export function useImageViewer(images: readonly ImagePreview[]) {
	const [index, setIndex] = useState<number | null>(null);
	const opener = useRef<HTMLElement | null>(null);
	const show = useCallback(
		(url: string, from: HTMLElement | null) => {
			opener.current = from;
			setIndex(imageIndex(images, url));
		},
		[images],
	);
	const close = useCallback(() => {
		setIndex(null);
		const from = opener.current;
		opener.current = null;
		// After the dialog closed and the browser restored its own focus.
		requestAnimationFrame(() => from?.focus());
	}, []);
	return { index, show, setIndex, close };
}
