import { describe, expect, it } from "vitest";
import { toViewSource } from "./convex";

type ServerSource = Parameters<typeof toViewSource>[0];

const row = (patch: Record<string, unknown> = {}): ServerSource =>
	({
		id: "src_1",
		connectionId: "conn_lin",
		name: "Triaged this week",
		enabled: true,
		section: "triaged",
		filter: { team: "team_app" },
		fields: { app: { from: "project" } },
		lastSyncAt: 10,
		openCount: 4,
		createdAt: 1,
		...patch,
	}) as unknown as ServerSource;

describe("toViewSource", () => {
	it("keeps a known sync error and reads an unknown one as unreachable", () => {
		expect(toViewSource(row()).lastError).toBeUndefined();
		expect(toViewSource(row({ lastError: "revoked" })).lastError).toBe(
			"revoked",
		);
		// A newer server's code still means the last sync failed (W9i banner).
		expect(toViewSource(row({ lastError: "teapot" })).lastError).toBe(
			"unreachable",
		);
	});
});
