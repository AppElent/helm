import { describe, expect, it } from "vitest";
import { providerName } from "./connections.ts";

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
