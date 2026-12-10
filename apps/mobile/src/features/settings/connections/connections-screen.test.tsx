import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { FakeScenario } from "../../../data/fake-fixtures";
import {
	createFakeHelmData,
	type FakeHelmData,
} from "../../../data/fake-helm-data";
import { HelmDataProvider } from "../../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { ConnectionsScreen } from "./connections-screen";

const mockRouter = { push: jest.fn() };
const mockParams: { focus?: string } = {};
jest.mock("expo-router", () => ({
	useRouter: () => mockRouter,
	useLocalSearchParams: () => mockParams,
}));
const mockNetwork = { isConnected: true as boolean | undefined };
jest.mock("expo-network", () => ({ useNetworkState: () => mockNetwork }));
jest.mock("expo-clipboard", () => ({
	setStringAsync: jest.fn(() => Promise.resolve(true)),
}));
jest.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

async function setup(scenario: FakeScenario = "default") {
	const data = createFakeHelmData(scenario);
	await render(
		<LocaleProvider config={i18nConfig}>
			<HelmDataProvider source={data}>
				<ConnectionsScreen />
			</HelmDataProvider>
		</LocaleProvider>,
	);
	return data;
}

/** The callbacks marked "T3 start", by account. */
const marked = (data: FakeHelmData) =>
	data
		.getState()
		.connections.connections.filter((c) => c.t3Start)
		.map((c) => c.account);

const t3Switches = () => screen.getAllByRole("switch", { name: "T3 start" });

beforeEach(() => {
	jest.clearAllMocks();
	jest.useFakeTimers();
	mockNetwork.isConnected = true;
	delete mockParams.focus;
});

afterEach(() => {
	jest.useRealTimers();
});

it("shows a T3 start switch under each callback, on for the marked one", async () => {
	const data = await setup();
	expect(marked(data)).toEqual(["T3"]);
	const [t3, openBot] = t3Switches();
	expect(t3?.props.accessibilityState).toMatchObject({ checked: true });
	expect(openBot?.props.accessibilityState).toMatchObject({ checked: false });
	expect(screen.getByText("Prepare in T3 sends here")).toBeTruthy();
	expect(screen.queryByText(/Turn on T3 start for the webhook/)).toBeNull();
});

it("moves the mark in one step, and undo puts it back", async () => {
	const data = await setup();
	const openBot = t3Switches()[1];
	if (!openBot) throw new Error("no OpenBot switch");
	await act(async () => {
		fireEvent.press(openBot);
	});
	expect(marked(data)).toEqual(["OpenBot"]);
	expect(
		screen.getByText("The T3 start is now Webhook · OpenBot"),
	).toBeTruthy();
	expect(
		screen.getByText("Webhook · T3 gets no start requests anymore."),
	).toBeTruthy();
	await act(async () => {
		fireEvent.press(screen.getByRole("button", { name: "Undo" }));
	});
	expect(marked(data)).toEqual(["T3"]);
});

it("turns the T3 start off without asking, with the footer and an undo", async () => {
	const data = await setup();
	const t3 = t3Switches()[0];
	if (!t3) throw new Error("no T3 switch");
	await act(async () => {
		fireEvent.press(t3);
	});
	expect(marked(data)).toEqual([]);
	expect(data.getState().threadStarts.connected).toBe(false);
	expect(screen.getByText("No T3 start anymore")).toBeTruthy();
	expect(screen.getByText(/Turn on T3 start for the webhook/)).toBeTruthy();
	await act(() => jest.advanceTimersByTime(5_000));
	expect(screen.queryByText("No T3 start anymore")).toBeNull();
});

it("drops the off notice and its undo when another callback is turned on", async () => {
	// T3 off, then OpenBot on within the undo window: OpenBot replaces
	// nothing, but the stale undo must not move the mark back to T3.
	const data = await setup();
	const [t3, openBot] = t3Switches();
	if (!t3 || !openBot) throw new Error("no T3 or OpenBot switch");
	await act(async () => {
		fireEvent.press(t3);
	});
	expect(screen.getByText("No T3 start anymore")).toBeTruthy();
	await act(async () => {
		fireEvent.press(openBot);
	});
	expect(marked(data)).toEqual(["OpenBot"]);
	expect(screen.queryByText("No T3 start anymore")).toBeNull();
	expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

it("an undo does nothing, without an error, after a change made elsewhere", async () => {
	// T3 off here; the web then turns OpenBot on, which this screen never saved.
	const data = await setup();
	const t3 = t3Switches()[0];
	if (!t3) throw new Error("no T3 switch");
	await act(async () => {
		fireEvent.press(t3);
	});
	await act(async () => {
		await data.actions.setThreadStart("c_cb_openbot", true);
	});
	await act(async () => {
		fireEvent.press(screen.getByRole("button", { name: "Undo" }));
	});
	expect(marked(data)).toEqual(["OpenBot"]);
	expect(screen.queryByText("Could not save the T3 start.")).toBeNull();
	expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

it("an undo does nothing once the mark moved away and came back elsewhere", async () => {
	const data = await setup();
	const openBot = t3Switches()[1];
	if (!openBot) throw new Error("no OpenBot switch");
	await act(async () => {
		fireEvent.press(openBot);
	});
	await act(async () => {
		await data.actions.setThreadStart("c_cb_openbot", false);
		await data.actions.setThreadStart("c_cb_openbot", true);
	});
	await act(async () => {
		fireEvent.press(screen.getByRole("button", { name: "Undo" }));
	});
	expect(marked(data)).toEqual(["OpenBot"]);
});

it("toggles when the row's text is tapped, not only the native switch", async () => {
	const data = await setup();
	const label = screen.getAllByText("T3 start")[1];
	if (!label) throw new Error("no OpenBot row");
	await act(async () => {
		fireEvent.press(label);
	});
	expect(marked(data)).toEqual(["OpenBot"]);
});

it("says so when saving fails, and keeps the mark", async () => {
	const data = await setup();
	data.actions.setThreadStart = () => Promise.reject(new Error("offline"));
	const openBot = t3Switches()[1];
	if (!openBot) throw new Error("no OpenBot switch");
	await act(async () => {
		fireEvent.press(openBot);
	});
	expect(screen.getByText("Could not save the T3 start.")).toBeTruthy();
	expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
	expect(marked(data)).toEqual(["T3"]);
});

it("names the callback the last save replaced when switches follow quickly", async () => {
	// No mark; OpenBot and then T3 are turned on before the list shows
	// OpenBot's save. The second save moved the mark from OpenBot, so the
	// toast says so and its undo goes back to OpenBot (APP-1209 review).
	const data = await setup();
	const marked0 = t3Switches()[0];
	if (!marked0) throw new Error("no T3 switch");
	await act(async () => {
		fireEvent.press(marked0);
	});
	expect(marked(data)).toEqual([]);
	await act(() => jest.advanceTimersByTime(5_000));
	const save = data.actions.setThreadStart;
	let release = () => {};
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	data.actions.setThreadStart = async (id, on) => {
		await gate;
		return save(id, on);
	};
	const [t3, openBot] = t3Switches();
	if (!t3 || !openBot) throw new Error("no T3 start switches");
	// The second switch is used before the first one's save comes back.
	await fireEvent.press(openBot);
	await fireEvent.press(t3);
	await act(async () => release());
	expect(marked(data)).toEqual(["T3"]);
	expect(screen.getByText("The T3 start is now Webhook · T3")).toBeTruthy();
	expect(
		screen.getByText("Webhook · OpenBot gets no start requests anymore."),
	).toBeTruthy();
	data.actions.setThreadStart = save;
	await act(async () => {
		fireEvent.press(screen.getByRole("button", { name: "Undo" }));
	});
	expect(marked(data)).toEqual(["OpenBot"]);
	await act(() => jest.advanceTimersByTime(5_000));
});

it("disables the switches offline, under the offline banner", async () => {
	mockNetwork.isConnected = false;
	await setup();
	expect(screen.getByText(/^Offline\. You see the last state/)).toBeTruthy();
	for (const control of t3Switches())
		expect(control.props.accessibilityState).toMatchObject({ disabled: true });
});
