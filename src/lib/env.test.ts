import { describe, expect, it } from "vitest";
import { e2eEnabled } from "./env";

describe("the e2e stub session", () => {
	it("runs only on the dev server in e2e mode", () => {
		expect(e2eEnabled({ DEV: true, MODE: "e2e" })).toBe(true);
		expect(e2eEnabled({ DEV: true, MODE: "development" })).toBe(false);
	});

	it("is never on in a built bundle, whatever the mode", () => {
		expect(e2eEnabled({ DEV: false, MODE: "e2e" })).toBe(false);
		expect(e2eEnabled({ DEV: false, MODE: "production" })).toBe(false);
	});
});
