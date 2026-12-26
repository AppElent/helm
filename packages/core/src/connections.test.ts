import { describe, expect, it } from "vitest";
import { cleanupSwitches, providerName } from "./connections.ts";

describe("providerName", () => {
	it("writes known providers as people do, in any case", () => {
		expect(providerName("linear")).toBe("Linear");
		expect(providerName("GITHUB")).toBe("GitHub");
		expect(providerName("sentry")).toBe("Sentry");
		expect(providerName("webhook")).toBe("Webhook");
	});

	it("keeps an unknown provider as given", () => {
		expect(providerName("Jira")).toBe("Jira");
	});

	it("keeps keys of Object.prototype as given", () => {
		for (const key of [
			"constructor",
			"toString",
			"__proto__",
			"hasOwnProperty",
			"Constructor",
		]) {
			expect(providerName(key)).toBe(key);
		}
	});
});

describe("cleanupSwitches", () => {
	const agents = [
		{ clientId: "a", name: "Operator" },
		{ clientId: "b", name: "Designer" },
	];

	it("offers every agent on an active callback, with the allowed ones on", () => {
		expect(
			cleanupSwitches(
				{
					kind: "callback",
					status: "active",
					cleanupAgents: [
						{ clientId: "b", name: "Designer" },
						{ clientId: "old", name: "Retired" },
					],
				},
				agents,
			),
		).toEqual([
			{ clientId: "a", name: "Operator", label: "Operator", on: false },
			{ clientId: "b", name: "Designer", label: "Designer", on: true },
			{ clientId: "old", name: "Retired", label: "Retired", on: true },
		]);
	});

	it("adds the client id when two agents post under the same name", () => {
		expect(
			cleanupSwitches({ kind: "callback", status: "active" }, [
				{ clientId: "a", name: "Claude" },
				{ clientId: "b", name: "Claude" },
				{ clientId: "c", name: "T3" },
			])?.map((row) => row.label),
		).toEqual(["Claude (a)", "Claude (b)", "T3"]);
	});

	it("has none for other kinds or a callback that is not active", () => {
		expect(
			cleanupSwitches({ kind: "issues", status: "active" }, agents),
		).toBeUndefined();
		for (const status of ["error", "revoked"])
			expect(
				cleanupSwitches({ kind: "callback", status }, agents),
			).toBeUndefined();
	});
});
