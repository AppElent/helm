import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";
import type { FakeScenario } from "../../../data/fake-fixtures";
import { createFakeHelmData } from "../../../data/fake-helm-data";
import { HelmDataProvider } from "../../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { ConnectionsScreen } from "./connections-screen";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));

async function setup(scenario: FakeScenario = "default") {
	const source = createFakeHelmData(scenario);
	await render(
		<LocaleProvider config={i18nConfig}>
			<HelmDataProvider source={source}>
				<ConnectionsScreen />
			</HelmDataProvider>
		</LocaleProvider>,
	);
	return source;
}

it("lists each callback with its secret and last delivery, without a switch", async () => {
	await setup();
	expect(screen.getByText("Webhook · T3")).toBeTruthy();
	expect(screen.getByText("Webhook · OpenBot")).toBeTruthy();
	expect(screen.getByText(/7f2a/)).toBeTruthy();
	expect(screen.getByText(/c91e/)).toBeTruthy();
	// The one switch is the account's T3 setting, not a callback's.
	expect(screen.getAllByRole("switch")).toHaveLength(1);
	expect(screen.queryByText(/T3 start/)).toBeNull();
});

it("switches the factory workflow for Open in T3 (APP-1960)", async () => {
	await setup();
	const toggle = screen.getByRole("switch", { name: "Factory workflow" });
	expect(toggle.props.value).toBe(false);
	await fireEvent(toggle, "valueChange", true);
	expect(
		screen.getByRole("switch", { name: "Factory workflow" }).props.value,
	).toBe(true);
});

it("holds the T3 switch while it saves, and moves it back on failure", async () => {
	const source = await setup();
	let fail: (error: Error) => void = () => {};
	const save = jest
		.spyOn(source.actions, "saveSettings")
		.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
	const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
	const toggle = () => screen.getByRole("switch", { name: "Factory workflow" });
	await fireEvent(toggle(), "valueChange", true);
	expect(toggle().props.value).toBe(true);
	expect(toggle().props.disabled).toBe(true);
	await fireEvent(toggle(), "valueChange", false);
	expect(save).toHaveBeenCalledTimes(1);
	await act(async () => fail(new Error("offline")));
	expect(toggle().props.value).toBe(false);
	expect(toggle().props.disabled).toBe(false);
	expect(alert).toHaveBeenCalled();
});

it("says when a connection was revoked", async () => {
	await setup("sourceRevoked");
	expect(screen.getAllByText(/revoked/i).length).toBeGreaterThan(0);
});
