import { describe, expect, test } from "vitest";
import crons from "./crons";

/** The registered crons, by name: the target function and its arguments. */
const all = (
	crons as unknown as {
		crons: Record<string, { name: string; args: unknown[] }>;
	}
).crons;

describe("crons", () => {
	test("every cron is registered, and no other", () => {
		expect(Object.keys(all)).toEqual([
			"deliveries safety net",
			"pull issue sources",
			"close stale Claude Code prompts",
		]);
	});

	test("the safety net runs the deliveries sweep (APP-1048)", () => {
		expect(all["deliveries safety net"].name).toBe("deliveries:sweep");
		expect(all["deliveries safety net"].args).toEqual([{}]);
	});

	test("issue sources sync through sync:tick (APP-1096)", () => {
		expect(all["pull issue sources"].name).toBe("sync:tick");
		expect(all["pull issue sources"].args).toEqual([{}]);
	});

	test("the prompt sweep closes stale Claude Code prompts (APP-1898)", () => {
		expect(all["close stale Claude Code prompts"].name).toBe("prompts:sweep");
		expect(all["close stale Claude Code prompts"].args).toEqual([{}]);
	});
});
