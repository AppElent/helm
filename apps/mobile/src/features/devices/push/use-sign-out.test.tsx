import { renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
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

it("takes a refusal as an answer, without asking", async () => {
	mockMutation.mockRejectedValue(new Error("refused"));
	const alert = jest.spyOn(Alert, "alert");
	const { result } = await render();
	expect(await result.current()).toBe(true);
	expect(alert).not.toHaveBeenCalled();
	expect(mockSignOut).toHaveBeenCalled();
});
