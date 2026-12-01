import { describe, expect, it } from "vitest";
import { createFakeHelmData } from "./fake-helm-data";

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
