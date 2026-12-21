import { describe, expect, it } from "vitest";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { isListSource, rowsFor } from "./rows";

function snapshot() {
	const api = createFakeHelm(demoState(Date.UTC(2026, 10, 30, 16)), {
		latencyMs: 0,
	});
	const value = api.getSnapshot();
	if (!value) throw new Error("no snapshot");
	return value;
}

describe("inbox rows", () => {
	it("accepts both inboxes and the nine sections as a list", () => {
		expect(isListSource("now")).toBe(true);
		expect(isListSource("actions")).toBe(true);
		expect(isListSource("triaged")).toBe(true);
		expect(isListSource("answered")).toBe(false);
	});

	it("splits open requests between decisions and actions and omits passive issues", () => {
		const s = snapshot();
		const now = rowsFor(s, "now");
		const actions = rowsFor(s, "actions");
		expect(actions.length).toBeGreaterThan(0);
		expect(
			actions.every(
				(r) => r.type === "item" && ["hands", "test"].includes(r.item.section),
			),
		).toBe(true);
		expect(
			[...now, ...actions]
				.filter((r) => r.type === "item")
				.map((r) => r.id)
				.sort(),
		).toEqual(s.items.map((i) => i.id).sort());
		for (const row of now) {
			if (row.type === "issue") expect(row.issue.unsure).toBeTruthy();
		}
	});

	it("leaves hidden sections out of Nu, but not out of the section itself", () => {
		const s = snapshot();
		const hidden = {
			...s,
			settings: { ...s.settings, hiddenSections: ["merge" as const] },
		};
		expect(
			rowsFor(hidden, "now").some(
				(r) => r.type === "item" && r.item.section === "merge",
			),
		).toBe(false);
		expect(rowsFor(hidden, "merge").length).toBeGreaterThan(0);
	});
});
