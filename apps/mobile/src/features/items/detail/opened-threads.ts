import {
	OPENED_THREADS_KEY,
	openedThreads,
	withOpenedThread,
} from "@helm/core/thread-start";
import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";

/**
 * Which started T3 threads this phone has opened, for the Links tint
 * (designs/item/prepare-in-t3_final.md, "Thread in Links"). Stored on the
 * device only; the card and the Links row share it.
 */
const listeners = new Set<() => void>();
let stored: string | null | undefined;

function read(): string | null {
	if (stored === undefined) {
		try {
			stored = SecureStore.getItem(OPENED_THREADS_KEY);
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
		SecureStore.setItem(OPENED_THREADS_KEY, next);
	} catch {
		// Not remembered across launches; the tint is only a hint.
	}
	for (const listener of listeners) listener();
}

/** Whether this phone has opened the thread; no thread counts as opened. */
export function useThreadOpened(threadId: string | undefined): boolean {
	const value = useSyncExternalStore(subscribe, read);
	return threadId ? openedThreads(value).includes(threadId) : true;
}
