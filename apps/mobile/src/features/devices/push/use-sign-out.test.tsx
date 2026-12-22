import { renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { isSigningOut, onRegisterAgain } from "./sign-out-gate";
import { RELEASE_WAIT_MS, useSignOut } from "./use-sign-out";

const mockSignOut = jest.fn(() => Promise.resolve());
const mockMutation = jest.fn();
const mockUnregister = jest.fn(() => Promise.resolve());
jest.mock("@clerk/expo", () => ({
	useClerk: () => ({ signOut: mockSignOut }),
}));
jest.mock("convex/react", () => ({
	useConvex: () => ({ mutation: mockMutation }),
}));
jest.mock("expo-notifications", () => ({
	unregisterForNotificationsAsync: () => mockUnregister(),
}));
jest.mock("../identity/device-identity", () => ({
	getInstallationId: () => Promise.resolve("install-1"),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
	<LocaleProvider config={i18nConfig}>{children}</LocaleProvider>
);
const render = () => renderHook(() => useSignOut(), { wrapper });

/** Presses the alert button whose style is `style`. */
function answer(style: "cancel" | "destructive") {
	return jest.spyOn(Alert, "alert").mockImplementation((_t, _b, buttons) => {
		buttons?.find((b) => b.style === style)?.onPress?.();
	});
}

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.useRealTimers());

it("forgets this phone on the server and at Apple, then signs out", async () => {
	mockMutation.mockResolvedValue(null);
	const { result } = await render();
	await result.current();
	expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
		installationId: "install-1",
	});
	expect(mockUnregister).toHaveBeenCalled();
	expect(mockSignOut).toHaveBeenCalled();
});

it("offline, signs out only when the person chooses to", async () => {
	jest.useFakeTimers();
	mockMutation.mockReturnValue(new Promise(() => {}));
	const { result } = await render();
	const stay = answer("cancel");
	let done = result.current();
	await jest.advanceTimersByTimeAsync(RELEASE_WAIT_MS);
	expect(await done).toBe(false);
	expect(stay).toHaveBeenCalledTimes(1);
	expect(mockSignOut).not.toHaveBeenCalled();
	answer("destructive");
	done = result.current();
	await jest.advanceTimersByTimeAsync(RELEASE_WAIT_MS);
	expect(await done).toBe(true);
	expect(mockUnregister).toHaveBeenCalled();
	expect(mockSignOut).toHaveBeenCalled();
});

it("asks too when Helm refuses, since the token stays", async () => {
	mockMutation.mockRejectedValue(new Error("signInRequired"));
	const stay = answer("cancel");
	const { result } = await render();
	expect(await result.current()).toBe(false);
	expect(stay).toHaveBeenCalledTimes(1);
	expect(mockSignOut).not.toHaveBeenCalled();
});

it("holds registration back while signing out, and registers again when the person stays", async () => {
	jest.useFakeTimers();
	let land: (value: null) => void = () => {};
	mockMutation.mockReturnValue(
		new Promise((resolve) => {
			land = resolve;
		}),
	);
	const again = jest.fn();
	const stop = onRegisterAgain(again);
	const { result } = await render();
	answer("cancel");
	const done = result.current();
	expect(isSigningOut()).toBe(true);
	await jest.advanceTimersByTimeAsync(RELEASE_WAIT_MS);
	await done;
	expect(isSigningOut()).toBe(false);
	expect(again).toHaveBeenCalledTimes(1);
	// The release lands once the phone is back online: register once more.
	land(null);
	await jest.advanceTimersByTimeAsync(0);
	expect(again).toHaveBeenCalledTimes(2);
	stop();
});

it("lets the next account register after signing out", async () => {
	mockMutation.mockResolvedValue(null);
	const { result } = await render();
	await result.current();
	expect(isSigningOut()).toBe(false);
});

it("joins a second tap to the sign-out under way", async () => {
	jest.useFakeTimers();
	mockMutation.mockReturnValue(new Promise(() => {}));
	const alert = answer("destructive");
	const { result } = await render();
	const first = result.current();
	const second = result.current();
	expect(second).toBe(first);
	await jest.advanceTimersByTimeAsync(RELEASE_WAIT_MS);
	expect(await first).toBe(true);
	expect(mockMutation).toHaveBeenCalledTimes(1);
	expect(alert).toHaveBeenCalledTimes(1);
	expect(mockSignOut).toHaveBeenCalledTimes(1);
});

it("registers again when signing out fails and the session stays", async () => {
	mockMutation.mockResolvedValue(null);
	mockSignOut.mockRejectedValueOnce(new Error("offline"));
	const again = jest.fn();
	const stop = onRegisterAgain(again);
	const { result } = await render();
	expect(await result.current()).toBe(false);
	expect(isSigningOut()).toBe(false);
	expect(again).toHaveBeenCalled();
	stop();
});
