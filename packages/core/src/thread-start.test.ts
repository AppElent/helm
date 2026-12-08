import { describe, expect, it } from "vitest";
import type { ItemKind } from "./model.ts";
import {
	openedThreads,
	type ThreadStart,
	t3CardState,
	withOpenedThread,
} from "./thread-start.ts";

const NOW = 1_800_000_000_000;
const hands = { kind: "hands" as ItemKind, status: "open" as const };
const base = { item: hands, connected: true, online: true };

function start(patch: Partial<ThreadStart> = {}): ThreadStart {
	return {
		itemId: "item_1",
		state: "pending",
		attempts: 1,
		requestedAt: NOW - 1_000,
		...patch,
	};
}

describe("t3CardState", () => {
	it("shows the card only on open manual items", () => {
		for (const kind of ["choice", "merge", "test", "design"] as ItemKind[])
			expect(
				t3CardState({ ...base, item: { kind, status: "open" }, start: null }),
			).toBe("hidden");
		expect(
			t3CardState({
				...base,
				item: { kind: "hands", status: "answered" },
				start: null,
			}),
		).toBe("hidden");
		expect(t3CardState({ ...base, start: null })).toBe("idle");
	});

	it("maps the start request to the design's states", () => {
		expect(t3CardState({ ...base, start: start() })).toBe("preparing");
		expect(t3CardState({ ...base, start: start({ state: "failed" }) })).toBe(
			"failed",
		);
		const ready = start({
			state: "ready",
			thread: { id: "t", url: "t3-thread://v2/env/t" },
			prompt: "Do it",
		});
		expect(t3CardState({ ...base, start: ready })).toBe("ready");
		// A thread that exists shows without a connection and offline too.
		expect(
			t3CardState({ ...base, start: ready, connected: false, online: false }),
		).toBe("ready");
	});

	it("leaves failed to the server, whatever the phone's clock says", () => {
		// Long past its minute on this clock, but the server has not timed it
		// out: still preparing. Only the server's `failed` shows as failed.
		expect(
			t3CardState({ ...base, start: start({ requestedAt: NOW - 3_600_000 }) }),
		).toBe("preparing");
		expect(
			t3CardState({ ...base, start: start({ requestedAt: NOW + 3_600_000 }) }),
		).toBe("preparing");
		expect(t3CardState({ ...base, start: start({ state: "failed" }) })).toBe(
			"failed",
		);
	});

	it("keeps preparing from the tap until the row shows the new attempt", () => {
		// First tap: no row yet, then the request returned attempt 1.
		expect(t3CardState({ ...base, start: null, asking: "sent" })).toBe(
			"preparing",
		);
		expect(t3CardState({ ...base, start: null, asking: 1 })).toBe("preparing");
		expect(t3CardState({ ...base, start: start(), asking: 1 })).toBe(
			"preparing",
		);
		// Opnieuw on a failed row: preparing until attempt 2 arrives.
		const failed = start({ state: "failed" });
		expect(t3CardState({ ...base, start: failed, asking: "sent" })).toBe(
			"preparing",
		);
		expect(t3CardState({ ...base, start: failed, asking: 2 })).toBe(
			"preparing",
		);
		// Once the row has it, the row decides again: a later timeout fails.
		expect(
			t3CardState({
				...base,
				start: start({ state: "failed", attempts: 2 }),
				asking: 2,
			}),
		).toBe("failed");
	});

	it("says when T3 is not connected or the phone is offline", () => {
		expect(t3CardState({ ...base, start: null, connected: false })).toBe(
			"noConnection",
		);
		expect(
			t3CardState({
				...base,
				start: start({ state: "failed" }),
				connected: false,
			}),
		).toBe("noConnection");
		expect(t3CardState({ ...base, start: null, online: false })).toBe(
			"offline",
		);
		// A request already out keeps showing its progress offline.
		expect(t3CardState({ ...base, start: start(), online: false })).toBe(
			"preparing",
		);
	});
});

describe("opened threads", () => {
	it("remembers each opened thread once, newest last", () => {
		const once = withOpenedThread(null, "a");
		expect(openedThreads(once)).toEqual(["a"]);
		const twice = withOpenedThread(withOpenedThread(once, "b"), "a");
		expect(openedThreads(twice)).toEqual(["b", "a"]);
	});

	it("reads nothing from a missing or broken value", () => {
		expect(openedThreads(null)).toEqual([]);
		expect(openedThreads("{")).toEqual([]);
		expect(openedThreads('{"a":1}')).toEqual([]);
		expect(openedThreads('["a",1]')).toEqual(["a"]);
	});

	it("keeps only the newest hundred", () => {
		let stored: string | null = null;
		for (let i = 0; i < 120; i++) stored = withOpenedThread(stored, `t${i}`);
		const ids = openedThreads(stored);
		expect(ids).toHaveLength(100);
		expect(ids[0]).toBe("t20");
		expect(ids.at(-1)).toBe("t119");
	});
});
