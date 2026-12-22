import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import feed from "../../../packages/core/src/__fixtures__/whats-new-feed.json";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";

let mockLocation: { pathname: string; search: { tab?: string } } = {
	pathname: "/",
	search: {},
};
vi.mock("@tanstack/react-router", () => ({
	Link: ({
		to,
		search: _search,
		...props
	}: { to: string; search?: unknown } & object) => <a href={to} {...props} />,
	useRouterState: ({
		select,
	}: {
		select: (s: { location: typeof mockLocation }) => unknown;
	}) => select({ location: mockLocation }),
}));

import { resetWhatsNewForTests, SEEN_KEY } from "./use-whats-new";
import { WhatsNewNotice } from "./WhatsNewNotice";

const fetchFeed = vi.spyOn(globalThis, "fetch");

// Keep one storage in memory, so each test starts empty.
const store = new Map<string, string>();
const memoryStorage = {
	getItem: (key: string) => store.get(key) ?? null,
	setItem: (key: string, value: string) => void store.set(key, value),
	clear: () => store.clear(),
};
Object.defineProperty(window, "localStorage", {
	configurable: true,
	value: memoryStorage,
});
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function renderNotice(locale: "nl" | "en" = "nl") {
	return render(
		<LocaleProvider config={i18nConfig} initialLocale={locale}>
			<WhatsNewNotice />
		</LocaleProvider>,
	);
}

beforeEach(() => {
	mockLocation = { pathname: "/", search: {} };
	store.clear();
	resetWhatsNewForTests();
	fetchFeed.mockReset();
	fetchFeed.mockImplementation(async () => Response.json(feed));
	// jsdom has no modal dialogs.
	HTMLDialogElement.prototype.showModal = vi.fn(function (
		this: HTMLDialogElement,
	) {
		this.open = true;
	});
	HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
		this.open = false;
	});
});
afterEach(cleanup);

it("shows the release the web runs once, in the reader's language, and remembers it", async () => {
	renderNotice("nl");
	expect(
		await screen.findByRole("heading", { name: "Nieuw in Helm" }),
	).toBeTruthy();
	// The web runs the newest release on the web, even before the App Store.
	expect(screen.getByText("Versie 1.1.0")).toBeTruthy();
	expect(screen.getByText("Bespreek een keuze in T3")).toBeTruthy();
	expect(screen.getByText("21 december 2026")).toBeTruthy();
	const shot = screen.getByRole("img");
	expect(shot.getAttribute("alt")).toBe(
		"Een keuze met de knop Bespreek in T3 onder de opties",
	);
	expect(shot.getAttribute("width")).toBe("402");
	expect(shot.getAttribute("height")).toBe("630");
	expect(store.get(SEEN_KEY)).toBe("1.1.0@2026-12-21");

	cleanup();
	resetWhatsNewForTests();
	renderNotice("nl");
	await flush();
	await flush();
	expect(screen.queryByRole("heading", { name: "Nieuw in Helm" })).toBeNull();
});

it("uses English text from the feed for an English reader", async () => {
	renderNotice("en");
	expect(
		await screen.findByRole("heading", { name: "New in Helm" }),
	).toBeTruthy();
	expect(screen.getByText("Discuss a choice in T3")).toBeTruthy();
	expect(screen.getByRole("img").getAttribute("alt")).toBe(
		"A choice with the Discuss in T3 button below the options",
	);
});

it("shows nothing offline, on an HTTP error or with storage blocked", async () => {
	fetchFeed.mockRejectedValueOnce(new TypeError("offline"));
	renderNotice();
	await flush();
	expect(screen.queryByRole("heading")).toBeNull();
	cleanup();

	resetWhatsNewForTests();
	fetchFeed.mockResolvedValueOnce(new Response("nope", { status: 503 }));
	renderNotice();
	await flush();
	expect(screen.queryByRole("heading")).toBeNull();
	cleanup();

	resetWhatsNewForTests();
	const setItem = memoryStorage.setItem;
	memoryStorage.setItem = () => {
		throw new Error("blocked");
	};
	try {
		renderNotice();
		await waitFor(() => expect(fetchFeed).toHaveBeenCalledTimes(3));
		await flush();
		expect(screen.queryByRole("heading")).toBeNull();
	} finally {
		memoryStorage.setItem = setItem;
	}
});

it("does not open over the Wat is er nieuw tab", async () => {
	mockLocation = { pathname: "/instellingen", search: { tab: "whats-new" } };
	renderNotice();
	await flush();
	expect(fetchFeed).not.toHaveBeenCalled();
	expect(store.has(SEEN_KEY)).toBe(false);
});
