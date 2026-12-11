import type { Item } from "@helm/core/items";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import * as SecureStore from "expo-secure-store";
import { Linking } from "react-native";
import type { FakeScenario } from "../../../data/fake-fixtures";
import {
	createFakeHelmData,
	type FakeHelmData,
} from "../../../data/fake-helm-data";
import { type HelmData, HelmDataProvider } from "../../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { PrepareInT3Card } from "./prepare-in-t3-card";

const mockRouter = { push: jest.fn() };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));
const mockNetwork = { isConnected: true as boolean | undefined };
jest.mock("expo-network", () => ({ useNetworkState: () => mockNetwork }));
jest.mock("expo-clipboard", () => ({
	setStringAsync: jest.fn(() => Promise.resolve(true)),
}));

function setup(
	scenario: FakeScenario = "default",
	wrap: (data: FakeHelmData) => HelmData = (data) => data,
) {
	const data = createFakeHelmData(scenario);
	const source = wrap(data);
	const view = (item: Item) =>
		render(
			<LocaleProvider config={i18nConfig}>
				<HelmDataProvider source={source}>
					<PrepareInT3Card item={item} />
				</HelmDataProvider>
			</LocaleProvider>,
		);
	return { data, view };
}

const openOf = (data: FakeHelmData, kind: Item["kind"]) => {
	const found = data
		.getState()
		.items.find((item) => item.kind === kind && item.status === "open");
	if (!found) throw new Error(`No open ${kind} item in the fake.`);
	return found;
};

beforeEach(() => {
	jest.clearAllMocks();
	jest.useFakeTimers();
	mockNetwork.isConnected = true;
});

afterEach(() => {
	jest.useRealTimers();
});

it("shows only on an open manual item", async () => {
	const { data, view } = setup();
	await view(openOf(data, "merge"));
	expect(screen.queryByTestId("prepare-in-t3")).toBeNull();
	await view({ ...openOf(data, "hands"), status: "answered" });
	expect(screen.queryByTestId("prepare-in-t3")).toBeNull();
});

it("prepares a thread, then copies the prompt and opens the thread", async () => {
	const { data, view } = setup();
	const item = openOf(data, "hands");
	const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
	await view(item);
	expect(screen.getByText("Work it through in T3")).toBeTruthy();
	await fireEvent.press(screen.getByRole("button", { name: "Prepare in T3" }));
	expect(data.getState().threadStarts.starts[item.id]?.state).toBe("pending");
	await act(() => jest.advanceTimersByTime(2_000));
	expect(screen.getByText("Thread ready")).toBeTruthy();
	await fireEvent.press(
		screen.getByRole("button", { name: "Copy and open thread" }),
	);
	await act(() => Promise.resolve());
	expect(Clipboard.setStringAsync).toHaveBeenCalledWith(
		expect.stringContaining(item.displayId),
	);
	expect(openURL).toHaveBeenCalledWith(`t3-thread://v2/local/thr-${item.id}`);
	// Opened on this phone: its Links row loses the tint.
	expect(SecureStore.setItem).toHaveBeenCalledWith(
		"helm.openedThreads",
		JSON.stringify([`thr-${item.id}`]),
	);
});

it("stays preparing from the tap until the live row shows the request", async () => {
	// The action answers before the live query has the pending row.
	let release = () => {};
	const { data, view } = setup("default", (fake) => ({
		...fake,
		useActions: () => {
			const actions = fake.useActions();
			return {
				...actions,
				prepareThread: async (itemId) => {
					await new Promise<void>((resolve) => {
						release = resolve;
					});
					return {
						itemId,
						state: "pending",
						attempts: 1,
						requestedAt: Date.now(),
					};
				},
			};
		},
	}));
	await view(openOf(data, "hands"));
	await fireEvent.press(screen.getByRole("button", { name: "Prepare in T3" }));
	expect(screen.getByRole("button", { name: "Preparing…" })).toBeDisabled();
	await act(async () => release());
	// No row yet: still preparing, never idle.
	expect(screen.getByRole("button", { name: "Preparing…" })).toBeDisabled();
	expect(screen.queryByRole("button", { name: "Prepare in T3" })).toBeNull();
});

it("links to Verbindingen without a T3 connection, with no button", async () => {
	const { data, view } = setup("noT3");
	await view(openOf(data, "hands"));
	expect(screen.getByText("No T3 connection yet.")).toBeTruthy();
	expect(screen.queryByRole("button")).toBeNull();
	await fireEvent.press(
		screen.getByRole("link", { name: "Connect T3 in Connections" }),
	);
	expect(mockRouter.push).toHaveBeenCalledWith({
		pathname: "/instellingen/verbindingen",
		params: { focus: "callbacks" },
	});
});

it("waits for a connection when offline", async () => {
	mockNetwork.isConnected = false;
	const { data, view } = setup();
	await view(openOf(data, "hands"));
	expect(screen.getByText("Available once you are back online.")).toBeTruthy();
	expect(screen.getByRole("button", { name: "Prepare in T3" })).toBeDisabled();
});
