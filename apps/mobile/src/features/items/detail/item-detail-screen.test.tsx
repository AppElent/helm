import type { Item } from "@helm/core/items";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { ItemDetailScreen } from "./item-detail-screen";

jest.mock("expo-router", () => ({
	useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));
jest.mock("expo-network", () => ({
	useNetworkState: () => ({ isConnected: true }),
}));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("./open-in-t3-card", () => ({ OpenInT3Card: () => null }));
jest.mock("../../answer/queue/answer-queue", () => ({
	useAnswerQueue: () => ({
		pendingFor: () => undefined,
		draftFor: () => undefined,
		submit: jest.fn(),
	}),
}));

const THREAD = { id: "thr_1", url: "t3-thread://v2/env/thr_1" };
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
jest.mock("../../../data/helm-data", () => ({
	useItem: () => mockItem,
	useSetupProposal: () => null,
}));

it("opens the T3 thread in Links in the T3 app", async () => {
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	await render(
		<LocaleProvider config={i18nConfig}>
			<ItemDetailScreen id={mockItem.id} />
		</LocaleProvider>,
	);
	await fireEvent.press(screen.getByRole("button", { name: /Thread/ }));
	expect(openURL).toHaveBeenCalledWith(THREAD.url);
});
