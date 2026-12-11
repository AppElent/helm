import { describe, expect, it } from "vitest";
import { toViewConnection, toViewSource } from "./convex";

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

describe("toViewConnection", () => {
	it("names callbacks on one host by their own name", () => {
		const account = (kind: string, name: string, host: string) =>
			toViewConnection(
				{
					id: "c",
					kind,
					provider: "webhook",
					name,
					account: host,
					status: "active",
				} as unknown as Parameters<typeof toViewConnection>[0],
				[],
			).account;
		expect(account("callback", "T3", "hooks.example")).toBe("T3");
		expect(account("callback", "OpenBot", "hooks.example")).toBe("OpenBot");
		expect(account("issues", "Mine", "AppElent")).toBe("AppElent");
	});
});
