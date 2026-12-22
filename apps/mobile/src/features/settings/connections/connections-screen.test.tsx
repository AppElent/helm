import { fireEvent, render, screen } from "@testing-library/react-native";
import type { FakeScenario } from "../../../data/fake-fixtures";
import { createFakeHelmData } from "../../../data/fake-helm-data";
import { HelmDataProvider } from "../../../data/helm-data";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { ConnectionsScreen } from "./connections-screen";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));

async function setup(scenario: FakeScenario = "default") {
	await render(
		<LocaleProvider config={i18nConfig}>
			<HelmDataProvider source={createFakeHelmData(scenario)}>
				<ConnectionsScreen />
			</HelmDataProvider>
		</LocaleProvider>,
	);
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

it("says when a connection was revoked", async () => {
	await setup("sourceRevoked");
	expect(screen.getAllByText(/revoked/i).length).toBeGreaterThan(0);
});
