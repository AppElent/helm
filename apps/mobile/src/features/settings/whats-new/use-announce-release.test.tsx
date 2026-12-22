import { renderHook, waitFor } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import feed from "../../../../../../packages/core/src/__fixtures__/whats-new-feed.json";
import {
	resetAnnounceForTests,
	useAnnounceRelease,
} from "./use-announce-release";
import { resetWhatsNewForTests, SEEN_KEY } from "./use-whats-new";

const mockPush = jest.fn();
let mockFocused = true;
jest.mock("expo-router", () => ({
	useIsFocused: () => mockFocused,
	useRouter: () => ({ push: mockPush }),
}));
// The fixture's 1.0.0 is in the App Store; its 1.1.0 is not yet.
let mockVersion = "1.0.0";
jest.mock("expo-constants", () => ({
	__esModule: true,
	default: {
		get expoConfig() {
			return { version: mockVersion };
		},
	},
}));

const store = new Map<string, string>();
const getItem = SecureStore.getItem as jest.Mock;
const setItem = SecureStore.setItem as jest.Mock;
const fetchFeed = jest.spyOn(globalThis, "fetch");
const ok = () =>
	Promise.resolve({ ok: true, json: async () => feed } as unknown as Response);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
	mockPush.mockClear();
	fetchFeed.mockReset();
	fetchFeed.mockImplementation(ok);
	mockFocused = true;
	mockVersion = "1.0.0";
	store.clear();
	getItem.mockImplementation((key: string) => store.get(key) ?? null);
	setItem.mockImplementation((key: string, value: string) =>
		store.set(key, value),
	);
	resetAnnounceForTests();
	resetWhatsNewForTests();
});

it("shows the phone's release once after an update and remembers it", async () => {
	store.set(SEEN_KEY, "0.9.0@2026-10-01");
	await renderHook(useAnnounceRelease);
	await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/nieuw-in-helm"));
	expect(store.get(SEEN_KEY)).toBe("1.0.0@2026-12-05");

	// The next launch, same version: nothing.
	resetAnnounceForTests();
	mockPush.mockClear();
	await renderHook(useAnnounceRelease);
	await flush();
	expect(mockPush).not.toHaveBeenCalled();
});

it("checks once per launch", async () => {
	const first = await renderHook(useAnnounceRelease);
	await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
	await first.unmount();
	store.clear();
	await renderHook(useAnnounceRelease);
	await flush();
	expect(mockPush).toHaveBeenCalledTimes(1);
});

it("never announces a version that is not in the App Store yet", async () => {
	mockVersion = "1.1.0";
	await renderHook(useAnnounceRelease);
	await flush();
	expect(mockPush).not.toHaveBeenCalled();
});

it("shows nothing offline, and tries again on a later visit", async () => {
	fetchFeed.mockRejectedValueOnce(new TypeError("Network request failed"));
	const first = await renderHook(useAnnounceRelease);
	await flush();
	expect(mockPush).not.toHaveBeenCalled();
	await first.unmount();
	await renderHook(useAnnounceRelease);
	await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
});

it("shows nothing when the marker cannot be stored", async () => {
	setItem.mockImplementation(() => {
		throw new Error("keychain locked");
	});
	await renderHook(useAnnounceRelease);
	await waitFor(() => expect(fetchFeed).toHaveBeenCalled());
	await flush();
	expect(mockPush).not.toHaveBeenCalled();
});

it("waits while Nu is covered", async () => {
	mockFocused = false;
	await renderHook(useAnnounceRelease);
	await flush();
	expect(fetchFeed).not.toHaveBeenCalled();
	expect(mockPush).not.toHaveBeenCalled();
});
