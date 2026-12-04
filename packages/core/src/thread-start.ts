import type { ItemKind, ItemStatus } from "./model.ts";

/**
 * "Samen afmaken in T3" (APP-1099, designs/item/prepare-in-t3_final.md and
 * designs/item/APP-1099-data-model.md): a tap asks Eric's T3 webhook task to
 * create an idle thread for a manual (`hands`) item, and the task writes the
 * thread and the filled-in prompt back. Shared by Convex, web and iOS.
 */

/** `pending`: sent, waiting for the thread. `ready`: it arrived. `failed`: it did not. */
export const THREAD_START_STATES = ["pending", "ready", "failed"] as const;
export type ThreadStartState = (typeof THREAD_START_STATES)[number];

/** A request with no thread back within this time counts as failed. */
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
 * The card's state, by the design's numbers: `idle` (1), `preparing` (2),
 * `ready` (3, the copy path), `failed` (6), `noConnection` (7), `offline`
 * (8). `hidden`: the item is not an open manual item, so there is no card.
 */
export type T3CardState =
	| "hidden"
	| "idle"
	| "preparing"
	| "ready"
	| "failed"
	| "noConnection"
	| "offline";

export function t3CardState(input: {
	item: { kind: ItemKind; status: ItemStatus };
	start: ThreadStart | null | undefined;
	/** The owner has a live "T3 start" callback connection. */
	connected: boolean;
	online: boolean;
	now: number;
}): T3CardState {
	const { item, start, connected, online, now } = input;
	if (item.kind !== "hands" || item.status !== "open") return "hidden";
	// A thread that exists always shows, even after the connection is gone.
	if (start?.thread && start.prompt !== undefined) return "ready";
	if (
		start?.state === "pending" &&
		now < start.requestedAt + THREAD_START_TIMEOUT_MS
	)
		return "preparing";
	if (!connected) return "noConnection";
	if (!online) return "offline";
	// A pending request past its time shows as failed before the server's
	// timeout lands, so the card never spins longer than the design says.
	return start ? "failed" : "idle";
}
