import { useSyncExternalStore } from "react";

/**
 * "Later" from a row's trailing swipe: the item leaves Nu on this phone until
 * the app restarts. It is a reading aid, not an answer; the item stays open
 * for agents and on the web.
 */
let later: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export function setLater(itemId: string) {
	later = new Set([...later, itemId]);
	for (const listener of listeners) listener();
}

export function restoreLater(ids: string[]) {
	const restored = new Set(later);
	for (const id of ids) restored.delete(id);
	later = restored;
	for (const listener of listeners) listener();
}

export function useLater(): ReadonlySet<string> {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => later,
	);
}
