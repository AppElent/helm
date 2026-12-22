import { describe, expect, it } from "vitest";
import { demoScenario } from "./demo-mode";

describe("demoScenario", () => {
	it("picks a known scenario in a dev build", () => {
		expect(demoScenario(true, "prompts")).toBe("prompts");
		expect(demoScenario(true, "empty")).toBe("empty");
	});

	it("is off outside dev builds", () => {
		expect(demoScenario(false, "prompts")).toBeUndefined();
	});

	it("is off when unset or unknown", () => {
		expect(demoScenario(true, undefined)).toBeUndefined();
		expect(demoScenario(true, "")).toBeUndefined();
		expect(demoScenario(true, "everything")).toBeUndefined();
	});
});
