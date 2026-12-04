import { describe, expect, it } from "vitest";
import type { ItemKind } from "./model.ts";
import {
	THREAD_START_TIMEOUT_MS,
	type ThreadStart,
	t3CardState,
} from "./thread-start.ts";

const NOW = 1_800_000_000_000;
const hands = { kind: "hands" as ItemKind, status: "open" as const };
const base = { item: hands, connected: true, online: true, now: NOW };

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

	it("shows a request past its minute as failed before the server says so", () => {
		expect(
			t3CardState({
				...base,
				start: start({ requestedAt: NOW - THREAD_START_TIMEOUT_MS }),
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
