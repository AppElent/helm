import { renderHook } from "@testing-library/react-native";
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

beforeEach(() => jest.clearAllMocks());

it("forgets this phone on the server and at Apple, then signs out", async () => {
	mockMutation.mockResolvedValue(null);
	const { result } = await renderHook(() => useSignOut());
	await result.current();
	expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
		installationId: "install-1",
	});
	expect(mockUnregister).toHaveBeenCalled();
	expect(mockSignOut).toHaveBeenCalled();
});

it("signs out offline too, without waiting for the server", async () => {
	jest.useFakeTimers();
	mockMutation.mockReturnValue(new Promise(() => {}));
	const { result } = await renderHook(() => useSignOut());
	const done = result.current();
	await jest.advanceTimersByTimeAsync(RELEASE_WAIT_MS);
	await done;
	expect(mockUnregister).toHaveBeenCalled();
	expect(mockSignOut).toHaveBeenCalled();
	jest.useRealTimers();
});
