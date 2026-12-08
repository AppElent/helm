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

/**
 * A tap on "Voorbereiden in T3" or "Opnieuw" still on its way: `"sent"`
 * while the request is out, then the attempt number it returned, until the
 * live start row shows that attempt. `null`: no tap in flight.
 */
export type T3Ask = "sent" | number | null;

/**
 * The card's state from the server's row only: "failed" is what the server
 * wrote (its timeout 60 s after the request, or a failed send), never the
 * phone's clock, so a clock set ahead or behind changes nothing (APP-1210).
 */
export function t3CardState(input: {
	item: { kind: ItemKind; status: ItemStatus };
	start: ThreadStart | null | undefined;
	/** The owner has a live "T3 start" callback connection. */
	connected: boolean;
	online: boolean;
	/** A tap in flight shows as preparing, with no idle frame before the row. */
	asking?: T3Ask;
}): T3CardState {
	const { item, start, connected, online, asking = null } = input;
	if (item.kind !== "hands" || item.status !== "open") return "hidden";
	// A thread that exists always shows, even after the connection is gone.
	if (start?.thread && start.prompt !== undefined) return "ready";
	if (
		asking === "sent" ||
		(typeof asking === "number" && (start?.attempts ?? 0) < asking)
	)
		return "preparing";
	if (start?.state === "pending") return "preparing";
	if (!connected) return "noConnection";
	if (!online) return "offline";
	return start ? "failed" : "idle";
}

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
