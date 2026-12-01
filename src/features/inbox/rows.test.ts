import { describe, expect, it } from "vitest";
import { createFakeHelm } from "../../lib/helm/fake";
import { demoState } from "../../lib/helm/seed";
import { isListSource, rowsFor, sectionCounts } from "./rows";

function snapshot() {
	const api = createFakeHelm(demoState(Date.UTC(2026, 10, 30, 16)), {
		latencyMs: 0,
	});
	const value = api.getSnapshot();
	if (!value) throw new Error("no snapshot");
	return value;
}

describe("inbox rows", () => {
	it("accepts only Nu and the nine sections as a list", () => {
		expect(isListSource("now")).toBe(true);
		expect(isListSource("triaged")).toBe(true);
		expect(isListSource("answered")).toBe(false);
	});

	it("puts every open item and the new and unsure issues in Nu", () => {
		const s = snapshot();
		const now = rowsFor(s, "now");
		expect(now.filter((r) => r.type === "item")).toHaveLength(s.items.length);
		for (const row of now) {
			if (row.type === "issue")
				expect(row.issue.scope === "new" || row.issue.unsure).toBeTruthy();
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

	it("counts each section, and only the unsure issues for Triaged", () => {
		const s = snapshot();
		const counts = sectionCounts(s);
		expect(counts.merge).toBe(rowsFor(s, "merge").length);
		expect(counts.triaged).toBe(
			(s.issues ?? []).filter((i) => i.scope === "triaged" && i.unsure).length,
		);
		expect(counts.triaged).toBeLessThan(rowsFor(s, "triaged").length);
	});
});
