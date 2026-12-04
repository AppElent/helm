import { useEffect, useSyncExternalStore } from "react";

/**
 * The connection page's short confirmation after the form closes ("Bron
 * bewaard. Helm haalt nu op."): set by the form, shown once, gone after a
 * few seconds.
 */
const SHOW_MS = 4_000;

type Flash = "saved" | "deleted";

let current: Flash | null = null;
const listeners = new Set<() => void>();

function emit() {
	for (const listener of listeners) listener();
}

export function showSourceFlash(flash: Flash) {
	current = flash;
	emit();
}

export function useSourceFlash(): Flash | null {
	const flash = useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => current,
	);
	useEffect(() => {
		if (!flash) return;
		const timer = setTimeout(() => {
			current = null;
			emit();
		}, SHOW_MS);
		return () => clearTimeout(timer);
	}, [flash]);
	return flash;
}
