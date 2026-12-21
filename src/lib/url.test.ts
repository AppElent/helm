import { describe, expect, it } from "vitest";
import { safeExternalUrl } from "./url";

describe("external links", () => {
	it("keeps absolute http and https addresses", () => {
		expect(safeExternalUrl("https://linear.app/appelent/issue/APP-1")).toBe(
			"https://linear.app/appelent/issue/APP-1",
		);
		expect(safeExternalUrl("http://example.com/")).toBe("http://example.com/");
	});

	it("drops other protocols and relative or broken addresses", () => {
		expect(safeExternalUrl("javascript:alert(1)")).toBeUndefined();
		expect(safeExternalUrl("vscode://open?file=x")).toBeUndefined();
		expect(safeExternalUrl("/i/app-1")).toBeUndefined();
		expect(safeExternalUrl("not a url")).toBeUndefined();
		expect(safeExternalUrl(undefined)).toBeUndefined();
	});
});
