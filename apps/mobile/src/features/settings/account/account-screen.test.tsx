import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, type AlertButton, Share } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { AccountScreen } from "./account-screen";

const mockDeleteData = jest.fn();
const mockQuery = jest.fn();
const mockSignOut = jest.fn();
const mockSession = {
	reload: jest.fn(async () => ({ factorVerificationAge: [1, -1] })),
	startVerification: jest.fn(),
	prepareFirstFactorVerification: jest.fn(),
	attemptFirstFactorVerification: jest.fn(),
};
const mockWrite = jest.fn();

jest.mock("@clerk/expo", () => ({
	useUser: () => ({
		user: {
			id: "user_eric",
			fullName: "Eric",
			primaryEmailAddress: { emailAddress: "eric@example.com" },
		},
	}),
	useClerk: () => ({ signOut: mockSignOut }),
	useAuth: () => ({ getToken: async () => "session-token" }),
	useSession: () => ({ session: mockSession }),
}));
jest.mock("convex/react", () => ({
	useAction: () => mockDeleteData,
	useConvex: () => ({ query: mockQuery }),
	useMutation: () => jest.fn(),
	// Test data off: `testData.availability` is false for this account.
	useQueries: () => ({ value: { available: false } }),
}));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-file-system", () => ({
	Paths: { cache: "file:///cache" },
	File: class {
		name: string;
		uri: string;
		exists = false;
		constructor(_dir: string, name: string) {
			this.name = name;
			this.uri = `file:///cache/${name}`;
		}
		create() {}
		delete() {}
		write(content: string) {
			// Async, as in expo-file-system 58: the share must wait for it.
			return new Promise<void>((resolve) =>
				setTimeout(() => {
					mockWrite(content);
					resolve();
				}, 0),
			);
		}
	},
}));
jest.mock("../../../../modules/helm-device-key", () => ({
	HelmDeviceKey: { deleteKey: jest.fn() },
}));

const alert = jest.spyOn(Alert, "alert");

beforeEach(() => {
	jest.clearAllMocks();
	// Tap the destructive "Delete everything" in the confirm alert.
	alert.mockImplementation((_title, _body, buttons?: AlertButton[]) => {
		buttons?.find((button) => button.style === "destructive")?.onPress?.();
	});
});

function renderScreen() {
	return render(
		<LocaleProvider config={i18nConfig}>
			<AccountScreen />
		</LocaleProvider>,
	);
}

/** Lets the press handlers' promises settle. */
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

const lastAlertBody = () => alert.mock.calls.at(-1)?.[1];

it("deletes after a recent sign-in, then signs out", async () => {
	mockDeleteData.mockResolvedValue({ done: true });
	await renderScreen();
	await fireEvent.press(screen.getByText("Delete your Helm data"));
	await flush();
	expect(mockDeleteData).toHaveBeenCalledWith({
		expectedSubject: "user_eric",
		sessionToken: "session-token",
	});
	expect(mockSignOut).toHaveBeenCalled();
});

it("asks an old sign-in for the emailed code instead of signing out", async () => {
	mockSession.reload.mockResolvedValueOnce({
		factorVerificationAge: [900, -1],
	});
	const needsCode = {
		status: "needs_first_factor",
		supportedFirstFactors: [
			{
				strategy: "email_code",
				emailAddressId: "idn_1",
				safeIdentifier: "e***@example.com",
			},
		],
	};
	mockSession.startVerification.mockResolvedValue(needsCode);
	mockSession.prepareFirstFactorVerification.mockResolvedValue(needsCode);
	mockSession.attemptFirstFactorVerification.mockResolvedValue({
		status: "complete",
	});
	const prompt = jest
		.spyOn(Alert, "prompt")
		.mockImplementation((_title, _body, buttons) => {
			if (Array.isArray(buttons)) buttons.at(-1)?.onPress?.("424242");
		});
	mockDeleteData.mockResolvedValue({ done: true });
	await renderScreen();
	await fireEvent.press(screen.getByText("Delete your Helm data"));
	await flush();
	expect(prompt.mock.calls[0]?.[1]).toContain("e***@example.com");
	expect(mockSession.attemptFirstFactorVerification).toHaveBeenCalledWith({
		strategy: "email_code",
		code: "424242",
	});
	expect(mockDeleteData).toHaveBeenCalled();
	expect(mockSignOut).toHaveBeenCalled();
});

it("says part is already deleted when a later batch fails", async () => {
	mockDeleteData
		.mockResolvedValueOnce({ done: false })
		.mockRejectedValueOnce(new Error("offline"));
	await renderScreen();
	await fireEvent.press(screen.getByText("Delete your Helm data"));
	await flush();
	expect(lastAlertBody()).toMatch(/Part of your Helm data/);
	expect(mockSignOut).not.toHaveBeenCalled();
});

it("says some data may be gone when the first call fails", async () => {
	mockDeleteData.mockRejectedValueOnce(new Error("offline"));
	await renderScreen();
	await fireEvent.press(screen.getByText("Delete your Helm data"));
	await flush();
	expect(lastAlertBody()).toMatch(/may already be gone/);
});

it("shares the export as a helm-export .json file", async () => {
	mockQuery.mockResolvedValue({ table: "items", rows: [{ a: 1 }], next: null });
	const share = jest
		.spyOn(Share, "share")
		.mockResolvedValue({ action: "sharedAction", activityType: undefined });
	await renderScreen();
	await fireEvent.press(screen.getByText("Download your data"));
	await flush();
	const [content] = share.mock.calls[0] ?? [];
	expect(content).toMatchObject({
		url: expect.stringMatching(/^file:\/\/\/cache\/helm-export-.*\.json$/),
	});
	expect(JSON.parse(mockWrite.mock.calls[0]?.[0]).tables.items).toEqual([
		{ a: 1 },
	]);
});

it("shares only after the file is written", async () => {
	mockQuery.mockResolvedValue({ table: "items", rows: [], next: null });
	const order: string[] = [];
	mockWrite.mockImplementation(() => order.push("written"));
	const share = jest.spyOn(Share, "share").mockImplementation(async () => {
		order.push("shared");
		return { action: "sharedAction", activityType: undefined };
	});
	await renderScreen();
	await fireEvent.press(screen.getByText("Download your data"));
	await flush();
	await flush();
	expect(share).toHaveBeenCalled();
	expect(order).toEqual(["written", "shared"]);
	expect(alert).not.toHaveBeenCalled();
});

function oldSession() {
	mockSession.reload.mockResolvedValueOnce({
		factorVerificationAge: [900, -1],
	});
	const needsCode = {
		status: "needs_first_factor",
		supportedFirstFactors: [
			{ strategy: "email_code", emailAddressId: "idn_1", safeIdentifier: "e" },
		],
	};
	mockSession.startVerification.mockResolvedValue(needsCode);
	mockSession.prepareFirstFactorVerification.mockResolvedValue(needsCode);
}

it("confirms identity before the destructive confirm", async () => {
	oldSession();
	jest.spyOn(Alert, "prompt").mockImplementation((_title, _body, buttons) => {
		if (Array.isArray(buttons)) buttons[0]?.onPress?.("");
	});
	await renderScreen();
	await fireEvent.press(screen.getByText("Delete your Helm data"));
	await flush();
	// Cancelled at the code: the destructive confirm never showed.
	expect(alert.mock.calls.map((call) => call[0])).not.toContain(
		"Delete your Helm data?",
	);
	expect(mockDeleteData).not.toHaveBeenCalled();
});

it("keeps the partial warning when the second confirmation fails", async () => {
	mockDeleteData.mockResolvedValueOnce({ done: false }).mockRejectedValueOnce(
		Object.assign(new Error("x"), {
			data: { code: "recentSignInRequired" },
		}),
	);
	mockSession.reload
		.mockResolvedValueOnce({ factorVerificationAge: [1, -1] })
		.mockRejectedValueOnce(new Error("offline"));
	await renderScreen();
	await fireEvent.press(screen.getByText("Delete your Helm data"));
	await flush();
	const body = String(lastAlertBody());
	expect(body).toMatch(/Part of your Helm data/);
	expect(body).toMatch(/could not confirm/);
	expect(body).not.toMatch(/Nothing was deleted/);
});

it("keeps the partial warning when another account signs in halfway", async () => {
	mockDeleteData
		.mockResolvedValueOnce({ done: false })
		.mockRejectedValueOnce(
			Object.assign(new Error("x"), { data: { code: "accountChanged" } }),
		);
	await renderScreen();
	await fireEvent.press(screen.getByText("Delete your Helm data"));
	await flush();
	const body = String(lastAlertBody());
	expect(body).toMatch(/Part of your Helm data/);
	expect(body).toMatch(/Another account/);
});
