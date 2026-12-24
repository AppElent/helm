import { getFunctionName } from "convex/server";
import { describe, expect, it, vi } from "vitest";
import {
	type ConvexLike,
	createConvexHelm,
	toTriageIssue,
	toViewConnection,
	toViewSource,
} from "./convex";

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

/**
 * A stub of `ConvexReactClient`: every query answers from `results` by its
 * function name (an Error is a failed read), and mutations are recorded.
 */
function stubClient(results: Record<string, unknown>) {
	const mutations: { name: string; args: unknown }[] = [];
	const client = {
		watchQuery: (query: never) => ({
			onUpdate: () => () => {},
			localQueryResult: () => {
				const result = results[getFunctionName(query)];
				if (result instanceof Error) throw result;
				return result;
			},
		}),
		query: async () => {
			throw new Error("not stubbed");
		},
		mutation: async (mutation: never, args: unknown) => {
			mutations.push({ name: getFunctionName(mutation), args });
			return null;
		},
		action: async () => null,
	} as unknown as ConvexLike;
	return { client, mutations };
}

/** The signed-in state the adapter waits for, with nothing in it. */
const EMPTY = {
	"items:listOpen": [],
	"items:listAnswered": [],
	"settings:get": {
		notifications: [],
		notifyUnsure: null,
		liveActivity: false,
		quietHours: null,
		hiddenSections: [],
		t3Factory: false,
	},
	"devices:list": [],
	"connections:list": { connections: [] },
	"routes:list": [],
	"sources:list": [],
	"setupProposals:list": [],
	"answers:listBehalf": [],
};

/** An answered item past every list, as `items.get` returns it. */
const DETAIL = {
	item: {
		id: "item_1",
		origin: { type: "mcp", clientId: "client_1", agent: "Claude" },
		section: "test",
		kind: "choice",
		title: "Werkt het?",
		options: [{ label: "Ja" }, { label: "Nee" }],
		links: [],
		refs: [],
		blocksWork: false,
		dedupeKey: "d",
		status: "answered",
		waitingSince: 1,
		createdAt: 1,
		updatedAt: 2,
	},
	answer: {
		id: "answer_1",
		itemId: "item_1",
		choice: "Ja",
		choiceIndex: 0,
		via: "user",
		at: 2,
		superseded: false,
	},
	deliveries: [
		{
			id: "delivery_1",
			action: "callback.notify",
			itemCallback: true,
			state: "failed",
			attempts: 3,
			updatedAt: 3,
		},
	],
	notes: [],
};

function watchedHelm(detail: unknown = DETAIL) {
	const stub = stubClient({ ...EMPTY, "items:get": detail });
	const helm = createConvexHelm(stub.client, { navigate: () => {} });
	helm.subscribe(() => {});
	return { helm, ...stub };
}

describe("watchItemAnswer", () => {
	it("lets Resend and Reopen act on the answer while it is watched", async () => {
		const { helm, mutations } = watchedHelm();
		const listener = vi.fn();
		helm.watchItemAnswer("item_1", listener);
		expect(listener).toHaveBeenLastCalledWith(
			expect.objectContaining({ id: "answer_1", itemId: "item_1" }),
		);
		await helm.resend("answer_1");
		await helm.reopen("answer_1");
		expect(mutations).toEqual([
			{ name: "deliveries:retry", args: { deliveryId: "delivery_1" } },
			{ name: "items:reopen", args: { itemId: "item_1" } },
		]);
	});

	it("gives notFound for both once the watch stops", async () => {
		const { helm, mutations } = watchedHelm();
		const stop = helm.watchItemAnswer("item_1", () => {});
		stop();
		await expect(helm.resend("answer_1")).rejects.toMatchObject({
			data: { code: "notFound" },
		});
		await expect(helm.reopen("answer_1")).rejects.toMatchObject({
			data: { code: "notFound" },
		});
		expect(mutations).toEqual([]);
	});

	it("keeps a second watch's row when the first one stops", async () => {
		const { helm, mutations } = watchedHelm();
		const first = helm.watchItemAnswer("item_1", () => {});
		helm.watchItemAnswer("item_1", () => {});
		first();
		await helm.resend("answer_1");
		expect(mutations).toEqual([
			{ name: "deliveries:retry", args: { deliveryId: "delivery_1" } },
		]);
	});

	it("gives null for a failed read", async () => {
		const { helm } = watchedHelm(new Error("Not found"));
		const listener = vi.fn();
		helm.watchItemAnswer("item_1", listener);
		expect(listener).toHaveBeenCalledWith(null);
		await expect(helm.resend("answer_1")).rejects.toMatchObject({
			data: { code: "notFound" },
		});
	});
});
