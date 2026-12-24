import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { i18nConfig, LocaleProvider } from "../lib/i18n";
import { AppShell } from "./AppShell";

vi.mock("@sentry/react", () => ({
	getFeedback: () => ({
		createForm: () => Promise.reject(new Error("blocked")),
	}),
}));
vi.mock("@tanstack/react-router", () => ({
	Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
	useRouterState: ({
		select,
	}: {
		select: (state: { location: { pathname: string } }) => unknown;
	}) => select({ location: { pathname: "/" } }),
	useMatches: ({
		select,
	}: {
		select: (matches: { routeId: string }[]) => unknown;
	}) => select([{ routeId: "/_app/" }]),
}));
vi.mock("../lib/helm", () => ({ useHelm: () => null }));
vi.mock("../features/inbox/filter-store", () => ({
	useListView: () => ({ rows: [], filtered: false }),
}));

// APP-1834: on a phone the menu closes as the form opens. If the form then
// fails, the fallback must not reopen inside that hidden menu.
it("shows the Melden fallback outside the closed phone menu", async () => {
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<AppShell>page</AppShell>
		</LocaleProvider>,
	);
	const menu = screen.getByRole("button", { name: "Menu" });
	fireEvent.click(menu);
	const nav = screen.getByRole("navigation", { name: "Hoofdnavigatie" });
	fireEvent.click(within(nav).getByRole("button", { name: "Melden" }));
	fireEvent.click(
		screen.getByRole("button", { name: /^Probleem/, hidden: true }),
	);

	const alert = await screen.findByRole("alert", { hidden: true });
	expect(alert).toHaveTextContent(
		"Melden kan hier niet. Probeer het later opnieuw.",
	);
	await waitFor(() => expect(menu).toHaveAttribute("aria-expanded", "false"));
	expect(nav).toHaveClass("hidden");
	expect(nav).not.toContainElement(alert);
});
