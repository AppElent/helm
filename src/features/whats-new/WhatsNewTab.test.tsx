import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import feed from "../../../packages/core/src/__fixtures__/whats-new-feed.json";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { resetWhatsNewForTests } from "./use-whats-new";
import { WhatsNewTab } from "./WhatsNewTab";

const fetchFeed = vi.spyOn(globalThis, "fetch");

function renderTab(locale: "nl" | "en" = "nl") {
	return render(
		<LocaleProvider config={i18nConfig} initialLocale={locale}>
			<WhatsNewTab />
		</LocaleProvider>,
	);
}

beforeEach(() => {
	resetWhatsNewForTests();
	fetchFeed.mockReset();
	fetchFeed.mockImplementation(async () => Response.json(feed));
});
afterEach(cleanup);

it("lists every release on the web, newest first, each update by date", async () => {
	renderTab("nl");
	const releases = await screen.findAllByRole("heading", { level: 2 });
	expect(releases.map((h) => h.textContent)).toEqual([
		"Versie 1.1.0",
		"Versie 1.0.0",
	]);
	expect(screen.getByText("nu op het web")).toBeTruthy();
	expect(
		screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
	).toEqual(["21 december 2026", "18 december 2026", "5 december 2026"]);
	expect(
		screen.getByRole("link", { name: /Alles op appelent.nl/ }),
	).toHaveAttribute("href", "https://appelent.nl/apps/helm/whats-new");
});

it("says so when the feed is empty", async () => {
	fetchFeed.mockImplementation(async () =>
		Response.json({ ...feed, releases: [] }),
	);
	renderTab("en");
	expect(await screen.findByText("Nothing to show yet.")).toBeTruthy();
	expect(
		screen.getByRole("link", { name: /Everything on appelent.nl/ }),
	).toHaveAttribute("href", "https://appelent.nl/en/apps/helm/whats-new");
});

it("links to the page when the feed will not load", async () => {
	fetchFeed.mockRejectedValue(new TypeError("offline"));
	renderTab("nl");
	expect(
		await screen.findByText("Wat er nieuw is, laadt nu niet."),
	).toBeTruthy();
	expect(
		screen.getByRole("link", { name: /Alles op appelent.nl/ }),
	).toHaveAttribute("href", "https://appelent.nl/apps/helm/whats-new");
});
