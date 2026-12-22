import {
	t3ChoicePrompt,
	t3ChoiceThreadUrl,
	t3NewThreadUrl,
	t3Prompt,
} from "@helm/core/t3-link";
import type { Item } from "@helm/core/view";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { OpenInT3 } from "./OpenInT3";

const seeded = (id: string): Item => {
	const found = demoState(Date.UTC(2026, 11, 8, 12)).items.find(
		(candidate) => candidate.id === id,
	);
	if (!found) throw new Error(`seed has no ${id}`);
	return found;
};
const item = seeded("app-19");
const factory = { locale: "nl", factory: true } as const;
const writeText = vi.fn<(text: string) => Promise<void>>();

const view = (shown: Item, withFactory = true) =>
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<OpenInT3 item={shown} factory={withFactory} />
		</LocaleProvider>,
	);

const pressCopy = () =>
	act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Kopieer prompt" }));
	});

beforeEach(() => {
	vi.useFakeTimers();
	writeText.mockReset().mockResolvedValue(undefined);
	vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it("links an open manual item to T3, and hides once answered", () => {
	const { unmount } = view(item);
	const link = screen.getByRole("link", { name: "Open in T3" });
	expect(link.getAttribute("href")).toBe(t3NewThreadUrl(item, factory));
	unmount();
	view({ ...item, status: "answered" });
	expect(screen.queryByTestId("open-in-t3")).toBeNull();
});

it("clears a failed copy on retry and resets the label after 2 seconds", async () => {
	writeText.mockRejectedValueOnce(new Error("blocked"));
	view(item);
	await pressCopy();
	expect(screen.getByRole("alert")).toBeTruthy();
	await pressCopy();
	expect(screen.queryByRole("alert")).toBeNull();
	expect(writeText).toHaveBeenLastCalledWith(t3Prompt(item, factory));
	expect(screen.getByRole("button", { name: "Gekopieerd" })).toBeTruthy();
	expect(screen.getByRole("status").textContent).toBe("Gekopieerd");
	act(() => vi.advanceTimersByTime(2_000));
	expect(screen.getByRole("button", { name: "Kopieer prompt" })).toBeTruthy();
	expect(screen.getByRole("status").textContent).toBe("");
});

it("offers an open choice a thread to talk it through, next to the answer", async () => {
	const choice = seeded("app-219");
	view(choice);
	expect(screen.getByRole("heading", { name: "Bespreek in T3" })).toBeTruthy();
	const prompted = { ...choice, recommended: 0 };
	expect(
		screen.getByRole("link", { name: "Open in T3" }).getAttribute("href"),
	).toBe(t3ChoiceThreadUrl(prompted, factory));
	await pressCopy();
	expect(writeText).toHaveBeenLastCalledWith(t3ChoicePrompt(prompted));
	expect(t3ChoicePrompt(prompted)).toContain("1. Vaste kolom (recommended)");
});

it("gives an account without the factory a generic prompt (APP-1960)", async () => {
	view(item, false);
	const generic = { locale: "nl", factory: false } as const;
	const href = screen
		.getByRole("link", { name: "Open in T3" })
		.getAttribute("href");
	expect(href).toBe(t3NewThreadUrl(item, generic));
	expect(href).not.toContain("repo=");
	await pressCopy();
	expect(writeText).toHaveBeenLastCalledWith(t3Prompt(item, generic));
});

it("shows on no other kind", () => {
	view(seeded("app-736"));
	expect(screen.getByTestId("open-in-t3")).toBeTruthy();
	const merge = demoState(Date.UTC(2026, 11, 8, 12)).items.find(
		(candidate) => candidate.kind === "merge",
	);
	if (!merge) throw new Error("seed has no merge item");
	const { container } = view(merge);
	expect(container.querySelector("[data-testid=open-in-t3]")).toBeNull();
});
