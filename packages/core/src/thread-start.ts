/**
 * "Samen afmaken in T3" (APP-1099, designs/item/prepare-in-t3_final.md and
 * designs/item/APP-1099-data-model.md): a tap asks Eric's T3 webhook task to
 * create an idle thread for a manual (`hands`) item, and the task writes the
 * thread and the filled-in prompt back. Shared by Convex, web and iOS.
 */

/** `pending`: sent, waiting for the thread. `ready`: it arrived. `failed`: it did not. */
export const THREAD_START_STATES = ["pending", "ready", "failed"] as const;
export type ThreadStartState = (typeof THREAD_START_STATES)[number];

/** A request with no thread back within this time fails (the server's timeout). */
export const THREAD_START_TIMEOUT_MS = 60_000;

/** The `connections.purpose` of the one callback that receives start requests. */
export const THREAD_START_PURPOSE = "threadStart";

/** The idle T3 thread a start request produced. */
export type StartedThread = { id: string; url: string; title?: string };

/** What every client sees of a start request; the request id never leaves. */
export type ThreadStart = {
	itemId: string;
	state: ThreadStartState;
	attempts: number;
	requestedAt: number;
	thread?: StartedThread;
	prompt?: string;
	readyAt?: number;
};

/**
 * "Thread in Links": the started thread's Links row is tinted until it is
 * first opened on that device. Each device keeps the opened thread ids under
 * this key, as JSON, in its own local store (never in Convex).
 */
export const OPENED_THREADS_KEY = "helm.openedThreads";

/** Enough for every open manual item; the oldest ids drop first. */
const OPENED_THREADS_KEPT = 100;

/** The thread ids a device stored; anything unreadable counts as none. */
export function openedThreads(stored: string | null | undefined): string[] {
	try {
		const value: unknown = JSON.parse(stored ?? "[]");
		return Array.isArray(value)
			? value.filter((id): id is string => typeof id === "string")
			: [];
	} catch {
		return [];
	}
}

/** The stored value with `threadId` added as the newest. */
export function withOpenedThread(
	stored: string | null | undefined,
	threadId: string,
): string {
	const kept = openedThreads(stored).filter((id) => id !== threadId);
	return JSON.stringify([...kept, threadId].slice(-OPENED_THREADS_KEPT));
}
