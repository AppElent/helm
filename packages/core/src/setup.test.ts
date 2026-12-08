import { describe, expect, it } from "vitest";
import { MESSAGES } from "./messages.ts";
import {
	type SetupProposal,
	setupCardState,
	setupCounts,
	setupGroupCount,
	setupRowSentence,
	setupRows,
	setupWasText,
} from "./setup.ts";

const nl = MESSAGES.nl;

const proposal: SetupProposal = {
	itemId: "item_1",
	state: "open",
	change: {
		connections: [
			{ ref: "c1", name: "T3 factory", url: "https://t3.example.com/wake" },
		],
		routes: [
			{
				op: "add",
				name: "Testen",
				match: { section: "test" },
				actions: [{ type: "callback.notify", connection: { ref: "c1" } }],
			},
			{
				op: "change",
				routeId: "route_1",
				actions: [{ type: "callback.notify", connection: { ref: "c1" } }],
			},
			{ op: "disable", routeId: "route_2" },
		],
	},
	before: [
		{
			routeId: "route_1",
			name: "Keuzes",
			match: { section: "choice" },
			actions: [{ type: "callback.notify", connectionId: "conn_1" }],
			enabled: true,
		},
		{
			routeId: "route_2",
			name: "Oud",
			match: {},
			actions: [{ type: "callback.notify", connectionId: "conn_1" }],
			enabled: true,
		},
	],
	connectionNames: { conn_1: "OpenBot" },
	stale: null,
};

const rows = () =>
	setupRows(proposal, (route) =>
		setupWasText(nl, route, proposal.connectionNames),
	);

describe("setup proposal rows", () => {
	it("lists Verbindingen first, then each route with its mark", () => {
		expect(rows().map((r) => [r.group, r.mark, r.name])).toEqual([
			["connections", "added", "T3 factory"],
			["routes", "added", "Testen"],
			["routes", "changed", "Keuzes"],
			["routes", "disabled", "Oud"],
		]);
	});

	it("marks an action that comes as added and one that goes as removed", () => {
		const changed = rows()[2];
		expect(changed).toMatchObject({
			actions: [
				{ type: "callback.notify", target: "T3 factory", diff: "added" },
				{ type: "callback.notify", target: "OpenBot", diff: "removed" },
			],
			was: "Callback OpenBot",
		});
		expect(rows()[3]).toMatchObject({ noLongerSends: "OpenBot" });
	});

	it("reads each row as one sentence", () => {
		const [connection, added, changed, disabled] = rows();
		if (!connection || !added || !changed || !disabled) throw new Error();
		expect(setupRowSentence(nl, connection)).toBe(
			"Nieuw: verbinding T3 factory, https://t3.example.com/wake.",
		);
		expect(setupRowSentence(MESSAGES.en, added)).toBe(
			"New: route Testen, Callback T3 factory.",
		);
		expect(setupRowSentence(MESSAGES.en, changed)).toBe(
			"Changed: route Keuzes, Callback T3 factory, no longer Callback OpenBot.",
		);
		expect(setupRowSentence(MESSAGES.en, disabled)).toBe(
			"Off: route Oud, No longer sends to OpenBot.",
		);
	});

	it("counts the change per group", () => {
		const counts = setupCounts(proposal.change);
		expect(counts).toEqual({
			connectionsAdded: 1,
			routesAdded: 1,
			routesChanged: 1,
			routesDisabled: 1,
			total: 4,
		});
		expect(
			setupGroupCount(MESSAGES.en, {
				added: counts.routesAdded,
				changed: counts.routesChanged,
				disabled: counts.routesDisabled,
			}),
		).toBe("1 new · 1 changed · 1 off");
	});

	it("maps the proposal to the card's state", () => {
		expect(setupCardState(proposal)).toBe("open");
		expect(
			setupCardState({
				...proposal,
				stale: { reason: "routeChanged", name: "Keuzes", at: 1 },
			}),
		).toBe("stale");
		expect(setupCardState({ ...proposal, state: "applied" })).toBe("applied");
		expect(setupCardState({ ...proposal, state: "rejected" })).toBe("rejected");
	});
});
