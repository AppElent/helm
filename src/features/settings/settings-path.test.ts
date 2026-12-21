import { isRedirect } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { Route } from "../../routes/instellingen.$tab";
import { settingsTabFromSlug } from "./settings-path";

function redirectFor(tab: string) {
	const beforeLoad = Route.options.beforeLoad as unknown as (ctx: {
		params: { tab: string };
	}) => unknown;
	try {
		beforeLoad({ params: { tab } });
	} catch (thrown) {
		if (isRedirect(thrown)) return thrown.options;
		throw thrown;
	}
	throw new Error("no redirect");
}

describe("/instellingen/$tab (APP-1093)", () => {
	it("sends the iOS app's connections link to the Connections tab", () => {
		expect(redirectFor("verbindingen")).toMatchObject({
			to: "/instellingen",
			search: { tab: "connections" },
		});
	});

	it("sends the iOS app's routes link to the Routes tab", () => {
		expect(redirectFor("routes")).toMatchObject({
			to: "/instellingen",
			search: { tab: "routes" },
		});
	});

	it("sends an unknown name to settings without a tab", () => {
		expect(redirectFor("onbekend")).toMatchObject({
			to: "/instellingen",
			search: {},
		});
	});

	it("knows the Dutch names and the tab ids", () => {
		expect(settingsTabFromSlug("Verbindingen")).toBe("connections");
		expect(settingsTabFromSlug("meldingen")).toBe("notifications");
		expect(settingsTabFromSlug("secties")).toBe("sections");
		expect(settingsTabFromSlug("connections")).toBe("connections");
		expect(settingsTabFromSlug("wat-is-er-nieuw")).toBe("whats-new");
		expect(settingsTabFromSlug("nope")).toBeUndefined();
	});
});
