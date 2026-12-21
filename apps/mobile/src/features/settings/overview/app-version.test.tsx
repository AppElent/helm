import { render, screen } from "@testing-library/react-native";
import * as Updates from "expo-updates";
import { useMessages } from "../../../i18n";
import { AppVersion } from "./app-version";

jest.mock("expo-application", () => ({
	nativeApplicationVersion: "1.0.0",
	nativeBuildVersion: "12",
}));
// The running update's config.
jest.mock("expo-constants", () => ({ expoConfig: { version: "1.1.0" } }));
jest.mock("../../../i18n", () => ({ useMessages: jest.fn() }));

const { PHONE_MESSAGES } = jest.requireActual<
	typeof import("@helm/core/messages")
>("@helm/core/messages");
const updates = Updates as {
	-readonly [K in keyof typeof Updates]: (typeof Updates)[K];
};
const sha = process.env.EXPO_PUBLIC_GIT_SHA;

beforeEach(() => {
	jest.mocked(useMessages).mockReturnValue(PHONE_MESSAGES.nl);
	Object.assign(updates, {
		channel: "preview",
		isEmbeddedLaunch: false,
		updateId: "0193a4b2-aaaa-bbbb-cccc-000000000000",
		// 00:30 on 21 November in Amsterdam.
		createdAt: new Date("2026-11-20T23:30:00Z"),
	});
	process.env.EXPO_PUBLIC_GIT_SHA = "a1b2c3d4e5f6";
});

afterAll(() => {
	if (sha === undefined) delete process.env.EXPO_PUBLIC_GIT_SHA;
	else process.env.EXPO_PUBLIC_GIT_SHA = sha;
});

it("shows the build, the update's label and the channel", async () => {
	await render(<AppVersion />);
	expect(
		screen.getByText(
			"Versie 1.0.0 (12) · update 1.1.0 · 21 nov · a1b2c3d · preview",
		),
	).toBeTruthy();
});

it("says so on the embedded bundle, in both languages", async () => {
	updates.isEmbeddedLaunch = true;
	const { rerender } = await render(<AppVersion />);
	expect(
		screen.getByText("Versie 1.0.0 (12) · geen update · preview"),
	).toBeTruthy();
	jest.mocked(useMessages).mockReturnValue(PHONE_MESSAGES.en);
	await rerender(<AppVersion />);
	expect(
		screen.getByText("Version 1.0.0 (12) · no update · preview"),
	).toBeTruthy();
});

it("names an update published without its commit by its ID", async () => {
	delete process.env.EXPO_PUBLIC_GIT_SHA;
	await render(<AppVersion />);
	expect(
		screen.getByText("Versie 1.0.0 (12) · update 0193a4b2 · preview"),
	).toBeTruthy();
});

it("leaves the channel out on a local build", async () => {
	Object.assign(updates, { channel: null, updateId: null });
	await render(<AppVersion />);
	expect(screen.getByText("Versie 1.0.0 (12) · geen update")).toBeTruthy();
});
