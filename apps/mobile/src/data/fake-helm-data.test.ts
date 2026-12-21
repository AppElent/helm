import { serverErrorCode } from "@helm/core/errors";
import { SOURCE_MAX_ISSUES } from "@helm/core/sources";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FAKE_CATALOG, fakeSetup, SETUP_ITEM_ID } from "./fake-fixtures";
import { createFakeHelmData, FAKE_USER_ID } from "./fake-helm-data";
import {
	addSetupSecrets,
	bindSetupSecrets,
	dismissSetupSecret,
	getSetupSecrets,
} from "./setup-secrets";

const NOW = Date.UTC(2026, 10, 30, 9, 0);

function store() {
	let release: () => void = () => {};
	const settled = new Promise<void>((resolve) => {
		release = resolve;
	});
	const data = createFakeHelmData(
		"default",
		() => NOW,
		() => settled,
	);
	return { data, actions: data.actions, settle: release };
}

describe("fake Helm data", () => {
	it("closes the item on answer and settles its delivery later", async () => {
		const { data, actions, settle } = store();
		const item = data
			.getState()
			.items.find((candidate) => candidate.status === "open");
		if (!item) throw new Error("fixture has no open item");

		await actions.answer({
			itemId: item.id,
			choiceIndex: 0,
			itemVersion: item.version,
		});

		const after = data.getState();
		expect(
			after.items.find((candidate) => candidate.id === item.id)?.status,
		).toBe("answered");
		const answer = after.answers.find(
			(candidate) => candidate.itemId === item.id,
		);
		expect(answer?.deliveries.map((delivery) => delivery.state)).toEqual([
			"pending",
		]);

		settle();
		await Promise.resolve();
		await Promise.resolve();
		const settledAnswer = data
			.getState()
			.answers.find((candidate) => candidate.id === answer?.id);
		expect(settledAnswer?.deliveries.map((delivery) => delivery.state)).toEqual(
			["done"],
		);
	});

	it("refuses a second answer to the same item", async () => {
		const { data, actions } = store();
		const item = data
			.getState()
			.items.find((candidate) => candidate.status === "open");
		if (!item) throw new Error("fixture has no open item");
		await actions.answer({
			itemId: item.id,
			choiceIndex: 0,
			itemVersion: item.version,
		});
		await expect(
			actions.answer({
				itemId: item.id,
				choiceIndex: 0,
				itemVersion: item.version,
			}),
		).rejects.toThrow();
	});

	it("swaps to the empty scenario", () => {
		const { data } = store();
		data.setScenario("empty");
		expect(data.getState().items).toEqual([]);
	});
});

describe("fake issue sources", () => {
	const LINEAR = "c_linear";
	const draft = {
		name: "Bugs",
		enabled: true,
		section: "new" as const,
		filter: { team: "team_app" },
	};
	const code = async (promise: Promise<unknown>) => {
		try {
			await promise;
		} catch (error) {
			return serverErrorCode(error);
		}
		return null;
	};

	it("adds a source, then edits it and drops unsure for Nieuw", async () => {
		const { data, actions } = store();
		const id = await actions.saveSource({
			...draft,
			connectionId: LINEAR,
			unsure: { labels: ["lbl_twijfel"] },
		});
		const added = data.getState().sources.find((source) => source.id === id);
		expect(added).toMatchObject({ name: "Bugs", connectionId: LINEAR });
		expect(added?.unsure).toBeUndefined();

		await actions.saveSource({
			...draft,
			sourceId: id,
			connectionId: LINEAR,
			name: "  Bugs app  ",
		});
		expect(
			data.getState().sources.find((source) => source.id === id)?.name,
		).toBe("Bugs app");
	});

	it("refuses a source without a name", async () => {
		const { actions } = store();
		expect(
			await code(
				actions.saveSource({ ...draft, name: " ", connectionId: LINEAR }),
			),
		).toBe("invalidInput");
	});

	it("removes a source", async () => {
		const { data, actions } = store();
		const [first] = data.getState().sources;
		if (!first) throw new Error("fixture has no source");
		await actions.removeSource(first.id);
		expect(data.getState().sources.map((source) => source.id)).not.toContain(
			first.id,
		);
		expect(await code(actions.removeSource(first.id))).toBe("notFound");
	});

	it("tests a rule: matches, too broad and nothing", async () => {
		const { actions } = store();
		const base = { connectionId: LINEAR, section: "triaged" as const };
		const matches = await actions.testSource({
			...base,
			filter: { team: "team_app" },
			unsure: { labels: ["lbl_twijfel"] },
		});
		expect(matches.total).toBe(31);
		expect(matches.unsure).toBe(2);
		expect(matches.rows.length).toBeGreaterThan(0);

		const broad = await actions.testSource({ ...base, filter: {} });
		expect(broad.total).toBeGreaterThan(SOURCE_MAX_ISSUES);
		expect(broad.unsure).toBe(0);

		const none = await actions.testSource({
			...base,
			filter: { labels: ["lbl_blocked"] },
		});
		expect(none).toEqual({ total: 0, unsure: 0, rows: [] });
	});

	it("fails a test when access is revoked or the provider is down", async () => {
		const revoked = store();
		revoked.data.setScenario("sourceRevoked");
		const input = { connectionId: LINEAR, section: "new" as const, filter: {} };
		expect(await code(revoked.actions.testSource(input))).toBe(
			"providerRevoked",
		);
		expect(revoked.data.getState().sources.some((s) => s.lastError)).toBe(true);

		const down = store();
		down.data.setScenario("providerDown");
		expect(await code(down.actions.testSource(input))).toBe(
			"providerUnreachable",
		);
	});

	it("lists the provider's options", async () => {
		const { actions } = store();
		expect(await actions.sourceOptions(LINEAR)).toBe(FAKE_CATALOG);
		expect(await code(actions.sourceOptions("nope"))).toBe("notFound");
	});

	it("keeps sync errors while the provider is down or revoked", async () => {
		for (const scenario of ["providerDown", "sourceRevoked"] as const) {
			const { data, actions } = store();
			data.setScenario(scenario);
			await actions.syncNow();
			expect(data.getState().sources.some((s) => s.lastError)).toBe(true);
		}
	});

	it("stamps a sync on every enabled source", async () => {
		const { data, actions } = store();
		await actions.syncNow();
		for (const source of data.getState().sources.filter((s) => s.enabled))
			expect(source.lastSyncAt).toBe(NOW);
	});

	it("removes a connection with its sources", async () => {
		const { data, actions } = store();
		await actions.removeConnection(LINEAR);
		const state = data.getState();
		expect(state.connections.connections.map((c) => c.id)).not.toContain(
			LINEAR,
		);
		expect(state.sources).toEqual([]);
	});
});

describe("fake setup proposals (APP-1176)", () => {
	beforeEach(() => bindSetupSecrets(FAKE_USER_ID));
	afterEach(() => bindSetupSecrets(null));

	it("approving adds the callbacks and hands their secrets over once", async () => {
		const { data, actions } = store();
		const before = data.getState().connections.connections.length;
		const item = data.getState().items.find((i) => i.id === SETUP_ITEM_ID);
		if (!item) throw new Error("fixture has no setup item");

		await actions.answer({
			itemId: item.id,
			choiceIndex: 0,
			itemVersion: item.version,
		});

		const after = data.getState();
		expect(after.setup[SETUP_ITEM_ID]?.state).toBe("applied");
		expect(after.setup[SETUP_ITEM_ID]?.applied?.routes).toHaveLength(
			fakeSetup().change.routes.length,
		);
		const proposed = fakeSetup().change.connections.map((c) => c.name);
		expect(after.connections.connections.length).toBe(before + proposed.length);
		const secrets = getSetupSecrets(FAKE_USER_ID);
		expect(secrets.map((s) => s.name)).toEqual(proposed);
		for (const s of secrets) dismissSetupSecret(s.connectionId);
		expect(getSetupSecrets(FAKE_USER_ID)).toEqual([]);
	});

	it("rejecting changes nothing", async () => {
		const { data, actions } = store();
		const before = data.getState().connections.connections.length;
		const item = data.getState().items.find((i) => i.id === SETUP_ITEM_ID);
		if (!item) throw new Error("fixture has no setup item");

		await actions.answer({
			itemId: item.id,
			choiceIndex: 1,
			itemVersion: item.version,
		});

		const after = data.getState();
		expect(after.setup[SETUP_ITEM_ID]?.state).toBe("rejected");
		expect(after.connections.connections.length).toBe(before);
		expect(getSetupSecrets(FAKE_USER_ID)).toEqual([]);
	});

	it("keeps secrets only for the signed-in account", () => {
		const secret = {
			connectionId: "c1",
			name: "Hook",
			host: "example.com",
			secret: "whsec_1",
		};
		addSetupSecrets(FAKE_USER_ID, [secret]);
		expect(getSetupSecrets(FAKE_USER_ID)).toEqual([secret]);
		expect(getSetupSecrets("user_other")).toEqual([]);

		// Sign-out empties the queue, and a late approval response is dropped.
		bindSetupSecrets(null);
		addSetupSecrets(FAKE_USER_ID, [secret]);
		bindSetupSecrets("user_other");
		expect(getSetupSecrets("user_other")).toEqual([]);
		expect(getSetupSecrets(FAKE_USER_ID)).toEqual([]);
	});
});
