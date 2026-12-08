import {
	OPENED_THREADS_KEY,
	openedThreads,
	withOpenedThread,
} from "@helm/core/thread-start";
import { useSyncExternalStore } from "react";

/**
 * Which started T3 threads this browser has opened, for the Links tint
 * (designs/item/prepare-in-t3_final.md, "Thread in Links"). Stored in this
 * browser only; the card and the Links row share it.
 */
const listeners = new Set<() => void>();
let stored: string | null | undefined;

function read(): string | null {
	if (stored === undefined) {
		try {
			stored = window.localStorage.getItem(OPENED_THREADS_KEY);
		} catch {
			stored = null;
		}
	}
	return stored;
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function markThreadOpened(threadId: string) {
	const next = withOpenedThread(read(), threadId);
	stored = next;
	try {
		window.localStorage.setItem(OPENED_THREADS_KEY, next);
	} catch {
		// Private mode or blocked storage: the tint is only a hint.
	}
	for (const listener of listeners) listener();
}

/** Whether this browser has opened the thread; no thread counts as opened. */
export function useThreadOpened(threadId: string | undefined): boolean {
	// The server render has no storage; the browser's first render reads it.
	const value = useSyncExternalStore(subscribe, read, () => null);
	return threadId ? openedThreads(value).includes(threadId) : true;
}
