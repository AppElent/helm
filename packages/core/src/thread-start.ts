/**
 * "Samen afmaken in T3" (APP-1099, designs/item/prepare-in-t3_final.md and
 * designs/item/APP-1099-data-model.md): a tap asks Eric's T3 webhook task to
 * create an idle thread for a manual (`hands`) item, and the task writes the
 * thread and the filled-in prompt back. Only Convex uses this now.
 */

/** `pending`: sent, waiting for the thread. `ready`: it arrived. `failed`: it did not. */
export const THREAD_START_STATES = ["pending", "ready", "failed"] as const;

/** A request with no thread back within this time fails (the server's timeout). */
export const THREAD_START_TIMEOUT_MS = 60_000;

/** The `connections.purpose` of the one callback that receives start requests. */
export const THREAD_START_PURPOSE = "threadStart";
