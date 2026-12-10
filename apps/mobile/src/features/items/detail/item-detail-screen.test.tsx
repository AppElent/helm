import type { Item } from "@helm/core/items";
import type { ThreadStart } from "@helm/core/thread-start";
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import { Linking, StyleSheet } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { ItemDetailScreen } from "./item-detail-screen";

jest.mock("expo-router", () => ({
	useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));
jest.mock("expo-network", () => ({
	useNetworkState: () => ({ isConnected: true }),
}));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("./prepare-in-t3-card", () => ({ PrepareInT3Card: () => null }));
jest.mock("../../answer/queue/answer-queue", () => ({
	useAnswerQueue: () => ({
		pendingFor: () => undefined,
		draftFor: () => undefined,
		submit: jest.fn(),
	}),
}));

const THREAD = {
	id: "thr_1",
	url: "t3-thread://v2/env/thr_1",
	title: "Rotate",
};
const mockItem = {
	id: "item_1",
	kind: "hands",
	status: "open",
	section: "now",
	title: "Rotate the Sentry token",
	options: [{ label: "Gedaan" }],
	refs: [
		{
			kind: "issue",
			provider: "Linear",
			externalId: "APP-1",
			url: "https://linear.app/x",
		},
		{ kind: "thread", provider: "T3", externalId: THREAD.id, url: THREAD.url },
	],
	links: [],
	createdAt: Date.now(),
	version: 1,
	origin: { type: "mcp", client: "OpenBot" },
} as unknown as Item;
const mockStart: ThreadStart = {
	itemId: mockItem.id,
	state: "ready",
	attempts: 1,
	requestedAt: 1,
	thread: THREAD,
	prompt: "Do it",
};

jest.mock("../../../data/helm-data", () => ({
	useItem: () => mockItem,
	useSetupProposal: () => null,
	useThreadStarts: () => ({
		connected: true,
		starts: { [mockItem.id]: mockStart },
	}),
}));

const ACCENT_SOFT = "rgba(242, 169, 59, 0.14)";
const background = (label: string) =>
	StyleSheet.flatten(
		screen.getByRole("button", { name: new RegExp(label) }).props.style,
	)?.backgroundColor;

it("tints the started thread in Links until it is opened on this phone", async () => {
	jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	await render(
		<LocaleProvider config={i18nConfig}>
			<ItemDetailScreen id={mockItem.id} />
		</LocaleProvider>,
	);
	expect(background("Thread")).toBe(ACCENT_SOFT);
	expect(background("Issue APP-1")).not.toBe(ACCENT_SOFT);
	await fireEvent.press(screen.getByRole("button", { name: /Thread/ }));
	expect(SecureStore.setItem).toHaveBeenCalledWith(
		"helm.openedThreads",
		JSON.stringify([THREAD.id]),
	);
	expect(background("Thread")).not.toBe(ACCENT_SOFT);
});
