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
