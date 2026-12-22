import type { Item } from "@helm/core/items";
import {
	t3ChoicePrompt,
	t3ChoiceThreadUrl,
	t3NewThreadUrl,
	t3Prompt,
} from "@helm/core/t3-link";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import { AccessibilityInfo, Linking } from "react-native";
import { createFakeHelmData } from "../../../data/fake-helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { OpenInT3Card } from "./open-in-t3-card";

jest.mock("expo-clipboard", () => ({
	setStringAsync: jest.fn(() => Promise.resolve(true)),
}));

/** The tests run in English (the fallback locale). */
const factory = { locale: "en", factory: true } as const;

const view = (item: Item, withFactory = true) =>
	render(
		<LocaleProvider config={i18nConfig}>
			<OpenInT3Card item={item} factory={withFactory} />
		</LocaleProvider>,
	);

const openOf = (kind: Item["kind"]) => {
	const found = createFakeHelmData("default")
		.getState()
		.items.find((item) => item.kind === kind && item.status === "open");
	if (!found) throw new Error(`No open ${kind} item in the fake.`);
	return found;
};

beforeEach(() => {
	jest.clearAllMocks();
	jest.useFakeTimers();
});

afterEach(() => {
	jest.useRealTimers();
});

it("shows only on an open manual item or choice", async () => {
	await view(openOf("merge"));
	expect(screen.queryByTestId("open-in-t3")).toBeNull();
	await view({ ...openOf("hands"), status: "answered" });
	expect(screen.queryByTestId("open-in-t3")).toBeNull();
	await view({ ...openOf("choice"), status: "answered" });
	expect(screen.queryByTestId("open-in-t3")).toBeNull();
});

it("offers an open choice a thread to talk it through", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	const item = openOf("choice");
	await view(item);
	expect(screen.getByText("Discuss in T3")).toBeTruthy();
	await fireEvent.press(screen.getByRole("link", { name: "Open in T3" }));
	expect(openURL).toHaveBeenCalledWith(t3ChoiceThreadUrl(item, factory));
	await fireEvent.press(screen.getByRole("button", { name: "Copy prompt" }));
	await act(() => Promise.resolve());
	expect(Clipboard.setStringAsync).toHaveBeenCalledWith(t3ChoicePrompt(item));
});

it("opens T3 with the item's project and prompt", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	const item = openOf("hands");
	await view(item);
	await fireEvent.press(screen.getByRole("link", { name: "Open in T3" }));
	expect(openURL).toHaveBeenCalledWith(t3NewThreadUrl(item, factory));
	expect(screen.queryByText(/^T3 did not open/)).toBeNull();
});

it("gives an account without the factory a generic prompt (APP-1960)", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	const generic = { locale: "en", factory: false } as const;
	const item = openOf("hands");
	await view(item, false);
	await fireEvent.press(screen.getByRole("link", { name: "Open in T3" }));
	expect(openURL).toHaveBeenCalledWith(t3NewThreadUrl(item, generic));
	expect(openURL.mock.calls[0]?.[0]).not.toContain("repo=");
	await fireEvent.press(screen.getByRole("button", { name: "Copy prompt" }));
	await act(() => Promise.resolve());
	expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
		t3Prompt(item, generic),
	);
});

it("says so when T3 is not on this phone, and copies the prompt", async () => {
	jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("no handler"));
	const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
	const item = openOf("hands");
	await view(item);
	await fireEvent.press(screen.getByRole("link", { name: "Open in T3" }));
	await act(() => Promise.resolve());
	expect(screen.getByText(/^T3 did not open/)).toBeTruthy();
	expect(announce).toHaveBeenCalledWith(
		expect.stringMatching(/^T3 did not open/),
	);
	await fireEvent.press(screen.getByRole("button", { name: "Copy prompt" }));
	await act(() => Promise.resolve());
	expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
		t3Prompt(item, factory),
	);
	expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
	await act(() => jest.advanceTimersByTime(2_000));
	expect(screen.getByRole("button", { name: "Copy prompt" })).toBeTruthy();
});

it("clears a failed copy when the retry works", async () => {
	jest
		.mocked(Clipboard.setStringAsync)
		.mockRejectedValueOnce(new Error("no clipboard"));
	const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
	await view(openOf("hands"));
	await fireEvent.press(screen.getByRole("button", { name: "Copy prompt" }));
	await act(() => Promise.resolve());
	expect(screen.getByText(/^Copying did not work/)).toBeTruthy();
	expect(announce).toHaveBeenCalledWith(
		expect.stringMatching(/^Copying did not work/),
	);
	await fireEvent.press(screen.getByRole("button", { name: "Copy prompt" }));
	await act(() => Promise.resolve());
	expect(screen.queryByText(/^Copying did not work/)).toBeNull();
	expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
});
