import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { feedbackFormOpen } from "../../lib/observability/feedback";

/**
 * Keyboard (designs/helm_final.md "Keyboard"): J and K move through the
 * list, Enter opens, 1–4 answer, T opens T3, N writes a note, / searches,
 * F opens the filters (APP-1943), R reverses an answer given on your
 * behalf (APP-1623), Esc goes back.
 * Screens mark their parts with data attributes; this hook only finds them.
 */
export function useShortcuts() {
	const router = useRouter();
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey) return;
			if (event.defaultPrevented) return;
			// Sentry's feedback form lives in a shadow root, where `target` is
			// only its host: the first element on the path is the real field.
			const path = event.composedPath?.() ?? [];
			const target = (
				path[0] instanceof HTMLElement ? path[0] : event.target
			) as HTMLElement | null;
			const typing =
				target?.closest("input, textarea, select, [contenteditable=true]") !==
				null;
			// A modal dialog or a popover such as the link preview owns the keys,
			// and so does Sentry's feedback form (its host is #sentry-feedback).
			if (document.querySelector("dialog[open], [data-shortcuts-off]")) return;
			// It is not modal, so focus can leave it while it stays open.
			if (
				feedbackFormOpen() ||
				path.some(
					(node) => node instanceof HTMLElement && node.id === FEEDBACK_HOST,
				)
			)
				return;
			if (typing) {
				if (event.key === "Escape") target?.blur();
				return;
			}
			const onItem = router.state.location.pathname.startsWith("/i/");
			const key = event.key.toLowerCase();
			if (key === "j" || key === "k") {
				event.preventDefault();
				move(key === "j" ? 1 : -1, onItem);
			} else if (key === "/") {
				const search = document.getElementById("inbox-search");
				if (search) {
					event.preventDefault();
					search.focus();
				}
			} else if (key === "f") {
				const filter = document.getElementById("inbox-filter-button");
				if (filter && isShown(filter)) {
					event.preventDefault();
					filter.click();
				}
			} else if (key === "n" && onItem) {
				const note = document.getElementById("item-note");
				if (note) {
					event.preventDefault();
					note.focus();
				}
			} else if (/^[1-4]$/.test(key) && onItem) {
				const option = document.querySelector<HTMLButtonElement>(
					`[data-option-key="${key}"]:not([disabled])`,
				);
				if (option) {
					event.preventDefault();
					option.click();
				}
			} else if (key === "r") {
				// "Terugdraaien" on an answer given on your behalf (APP-1623).
				const reverse = document.querySelector<HTMLButtonElement>(
					"[data-reverse-key]:not([disabled])",
				);
				if (reverse && isShown(reverse)) {
					event.preventDefault();
					reverse.click();
				}
			} else if (key === "t" && onItem) {
				// "Samen afmaken in T3": the card's link (APP-1208).
				const link = document.querySelector<HTMLAnchorElement>("[data-t3-key]");
				if (link) {
					event.preventDefault();
					link.click();
				}
			} else if (key === "escape" && onItem) {
				// Only where the list is hidden; from 1280 px both stay open.
				const back =
					document.querySelector<HTMLAnchorElement>("[data-back-link]");
				if (back && isShown(back)) back.click();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [router]);
}

/** The element Sentry's feedback form mounts its shadow root on. */
const FEEDBACK_HOST = "sentry-feedback";

const isShown = (element: HTMLElement) => element.getClientRects().length > 0;

/**
 * On an item, J and K open the next or previous item of the list it was
 * opened from (the item's own step links, in list order). On a list they move
 * focus over the visible rows; Enter then opens one, so an external issue
 * link only ever opens on an explicit Enter.
 */
function move(step: 1 | -1, onItem: boolean) {
	if (onItem) {
		document
			.querySelector<HTMLAnchorElement>(
				`a[data-step="${step === 1 ? "next" : "prev"}"]`,
			)
			?.click();
		return;
	}
	const links = [
		...document.querySelectorAll<HTMLAnchorElement>("a[data-row-link]"),
	].filter(isShown);
	if (links.length === 0) return;
	const current = links.indexOf(document.activeElement as HTMLAnchorElement);
	const next =
		links[
			current === -1
				? step === 1
					? 0
					: links.length - 1
				: Math.min(links.length - 1, Math.max(0, current + step))
		];
	next?.focus();
}
