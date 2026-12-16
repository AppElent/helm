import { t3NewThreadUrl, t3Prompt } from "@helm/core/t3-link";
import type { Item } from "@helm/core/view";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoState } from "../../lib/helm/seed";
import { i18nConfig, LocaleProvider } from "../../lib/i18n";
import { OpenInT3 } from "./OpenInT3";

const found = demoState(Date.UTC(2026, 11, 8, 12)).items.find(
	(candidate) => candidate.id === "app-19",
);
if (!found) throw new Error("seed has no app-19");
const item: Item = found;
const writeText = vi.fn<(text: string) => Promise<void>>();

const view = (shown: Item) =>
	render(
		<LocaleProvider config={i18nConfig} initialLocale="nl">
			<OpenInT3 item={shown} />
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
	expect(link.getAttribute("href")).toBe(t3NewThreadUrl(item));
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
	expect(writeText).toHaveBeenLastCalledWith(t3Prompt(item));
	expect(screen.getByRole("button", { name: "Gekopieerd" })).toBeTruthy();
	expect(screen.getByRole("status").textContent).toBe("Gekopieerd");
	act(() => vi.advanceTimersByTime(2_000));
	expect(screen.getByRole("button", { name: "Kopieer prompt" })).toBeTruthy();
	expect(screen.getByRole("status").textContent).toBe("");
});
