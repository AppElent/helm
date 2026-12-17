import { describe, expect, it } from "vitest";
import { toTriageIssue, toViewConnection, toViewSource } from "./convex";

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

	it("shows a callback still marked T3 start as a normal callback", () => {
		const row = {
			id: "c",
			kind: "callback",
			provider: "webhook",
			name: "T3",
			account: "hooks.example",
			status: "active",
		};
		const view = (extra: object) =>
			toViewConnection(
				{ ...row, ...extra } as unknown as Parameters<
					typeof toViewConnection
				>[0],
				[],
			);
		expect(view({ purpose: "threadStart" })).toEqual(view({}));
	});
});

it("surfaces the provider's question only after triage", () => {
	const item = {
		id: "item",
		origin: { type: "pull", sourceId: "src_1", externalId: "linear" },
		refs: [{ provider: "linear", kind: "issue", externalId: "ENG-1" }],
		section: "triaged",
		uncertainty: "missing:priority",
	} as unknown as Parameters<typeof toTriageIssue>[0];
	expect(toTriageIssue(item).unsure).toBe("noPriority");
	expect(
		toTriageIssue({ ...item, section: "new", uncertainty: undefined }).unsure,
	).toBeUndefined();
});
