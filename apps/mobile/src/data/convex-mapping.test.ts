import { DEFAULT_NOTIFICATION_SETTINGS } from "@helm/core/notification-settings";
import { describe, expect, it } from "vitest";
import {
	type AnsweredRow,
	type ServerConnections,
	type ServerItem,
	type ServerRoute,
	settingsUpdates,
	toAnswers,
	toConnections,
	toDevices,
	toItem,
	toRoutes,
	toSettings,
	unreachableProvider,
} from "./convex-mapping";

// Convex ids are branded strings; the mapping only passes them through.
const id = <T>(value: string) => value as unknown as T;

function serverItem(patch: Partial<ServerItem> = {}): ServerItem {
	return {
		id: id("k17abcdefghijkl"),
		origin: { type: "mcp", clientId: "client_1", agent: "T3" },
		section: "merge",
		kind: "merge",
		title: "Merge Helm iOS",
		options: [{ label: "Mergen", merges: true }, { label: "Niet nu" }],
		recommended: 0,
		links: [],
		refs: [
			{ kind: "issue", provider: "Linear", externalId: "APP-1059" },
			{
				kind: "pr",
				provider: "GitHub",
				externalId: "9",
				url: "https://github.com/x/y/pull/9",
				headSha: "abc1234",
			},
		],
		blocksWork: true,
		dedupeKey: "APP-1059:merge",
		status: "open",
		waitingSince: 1_000,
		createdAt: 2_000,
		updatedAt: 3_000,
		...patch,
	};
}

const connections: ServerConnections = {
	connections: [
		{
			id: id("conn_cb"),
			kind: "callback",
			provider: "webhook",
			auth: "secret",
			name: "T3 callback",
			status: "active",
			secretHint: "a1b2",
			lastUsedAt: 50,
			createdAt: 1,
			updatedAt: 2,
		},
		{
			id: id("conn_lin"),
			kind: "issues",
			provider: "Linear",
			auth: "oauth",
			name: "AppElent",
			status: "error",
			createdAt: 1,
			updatedAt: 2,
		},
	],
	openItemCallbacks: 2,
};

describe("toItem", () => {
	it("keeps the server's option order, merge flag and version", () => {
		const item = toItem(serverItem());
		expect(item.displayId).toBe("APP-1059");
		expect(item.options.map((o) => o.merges)).toEqual([true, undefined]);
		expect(item.version).toBe(3_000);
		expect(item.createdAt).toBe(1_000);
		expect(item.origin).toEqual({ type: "mcp", client: "T3" });
		expect(item.refs[0]?.url).toBe("");
	});

	it("shows merge and release in their own section and falls back to a short id", () => {
		const item = toItem(
			serverItem({ kind: "release", section: "choice", refs: [] }),
		);
		expect(item.section).toBe("release");
		expect(item.displayId).toBe("ghijkl");
	});
});

describe("toAnswers", () => {
	it("maps the current answer and names each delivery's target", () => {
		const row: AnsweredRow = {
			item: serverItem({ status: "answered" }),
			answer: {
				id: id("ans_1"),
				itemId: id("k17abcdefghijkl"),
				choice: "Mergen",
				choiceIndex: 0,
				comment: "ok",
				via: "device",
				at: 4_000,
				superseded: false,
			},
			deliveries: [
				{
					id: id("del_1"),
					action: "callback.notify",
					connectionId: id("conn_cb"),
					itemCallback: false,
					state: "failed",
					attempts: 3,
					lastError: "502",
					updatedAt: 5_000,
				},
			],
			state: "failed",
		};
		const closed: AnsweredRow = { ...row, answer: null, deliveries: [] };
		const [answer, ...rest] = toAnswers([row, closed], connections.connections);
		expect(rest).toEqual([]);
		expect(answer).toMatchObject({
			id: "ans_1",
			choice: "Mergen",
			note: "ok",
			item: { displayId: "APP-1059", section: "merge" },
			deliveries: [{ target: "T3 callback", state: "failed", at: 5_000 }],
		});
	});
});

describe("settings", () => {
	const server = {
		notifications: [
			{ section: "merge" as const, since: 10 },
			{ section: "triaged" as const, since: 11 },
		],
		notifyUnsure: 12,
		liveActivity: true,
		quietHours: { enabled: false, from: "22:00", to: "07:30" },
		hiddenSections: ["feedback" as const],
	};

	it("reads Triaged as unsure-only", () => {
		expect(toSettings(server).sections).toEqual({
			merge: 10,
			triagedUnsure: 12,
		});
	});

	it("sends only what changed", () => {
		const current = toSettings(server);
		expect(
			settingsUpdates(current, {
				sections: { merge: 10, choice: 99 },
				liveActivity: false,
			}),
		).toEqual([
			{ notifyUnsure: false },
			{ notification: { section: "choice", enabled: true } },
			{ liveActivity: false },
		]);
		expect(settingsUpdates(DEFAULT_NOTIFICATION_SETTINGS, {})).toEqual([]);
	});
});

describe("devices, connections and routes", () => {
	it("marks this phone", () => {
		const devices = toDevices(
			[
				{
					id: id("dev_1"),
					installationId: "inst-1",
					hasPush: false,
					hasLiveActivity: false,
					hasDeviceKey: true,
					registeredAt: 1,
					lastSeenAt: 2,
				},
			],
			"inst-1",
		);
		expect(devices).toEqual([
			{
				installationId: "inst-1",
				name: "inst-1",
				lastSeenAt: 2,
				current: true,
			},
		]);
	});

	it("lists the agents of the open items and the failing provider", () => {
		const overview = toConnections(
			connections,
			[serverItem(), serverItem({ id: id("k2"), createdAt: 9_000 })],
			"https://helm.example/mcp",
		);
		expect(overview.agents).toEqual([
			{ id: "client_1", name: "T3", itemCount: 2, lastAt: 9_000 },
		]);
		expect(overview.perItemCallbacks).toBe(2);
		expect(overview.connections[0]?.secretLast4).toBe("a1b2");
		expect(unreachableProvider(connections)).toBe("Linear");
	});

	it("shows only routes for exactly one section", () => {
		const route = (match: ServerRoute["match"]): ServerRoute => ({
			id: id("route"),
			name: "r",
			match,
			actions: [
				{
					type: "callback.notify",
					connectionId: id("conn_cb"),
					template: { nl: "Antwoord: {choice}" },
				},
			],
			order: 0,
			enabled: true,
			updatedAt: 0,
			lastWeek: { done: 3, failed: 1 },
		});
		const routes = toRoutes(
			[route({ section: "merge" }), route({ section: "merge", app: "Gather" })],
			connections.connections,
		);
		expect(routes).toEqual([
			{
				section: "merge",
				fixed: false,
				actions: [
					{
						kind: "callback.notify",
						provider: "webhook",
						name: "T3 callback",
						label: undefined,
						state: undefined,
						template: "Antwoord: {choice}",
					},
				],
				delivered7d: 3,
				failed7d: 1,
			},
		]);
	});
});
