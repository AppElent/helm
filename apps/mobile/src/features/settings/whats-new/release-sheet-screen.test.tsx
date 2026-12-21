import { fireEvent, render, screen } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import type { ReactElement, ReactNode } from "react";
import feed from "../../../../../../packages/core/src/__fixtures__/whats-new-feed.json";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { resetShakeToReportForTests } from "../../../observability/shake-to-report";
import { ReleaseSheetScreen } from "./release-sheet-screen";
import { resetWhatsNewForTests } from "./use-whats-new";

const mockRouter = { push: jest.fn(), back: jest.fn() };
let mockOptions: { title?: string; headerRight?: () => ReactNode } = {};
jest.mock("expo-router", () => ({
	useRouter: () => mockRouter,
	Stack: {
		Screen: ({ options }: { options: typeof mockOptions }) => {
			mockOptions = options;
			return null;
		},
	},
}));
jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: { version: "1.0.0" } },
}));
jest.mock("../../../observability/shake-to-report", () => {
	const actual = jest.requireActual("../../../observability/shake-to-report");
	return { ...actual, useShakeToReportBlocker: jest.fn() };
});
const { useShakeToReportBlocker } = jest.requireMock(
	"../../../observability/shake-to-report",
);

const fetchFeed = jest.spyOn(globalThis, "fetch");

beforeEach(() => {
	jest.clearAllMocks();
	resetWhatsNewForTests();
	resetShakeToReportForTests();
	(SecureStore.getItem as jest.Mock).mockImplementation((key: string) =>
		key === "helm.locale" ? "nl" : null,
	);
	fetchFeed.mockReset();
	fetchFeed.mockImplementation(() =>
		Promise.resolve({
			ok: true,
			json: async () => feed,
		} as unknown as Response),
	);
});

async function renderSheet() {
	await render(
		<LocaleProvider config={i18nConfig}>
			<ReleaseSheetScreen />
		</LocaleProvider>,
	);
}

it("shows the release this phone runs, and blocks shake-to-report while open", async () => {
	await renderSheet();
	expect(await screen.findByText("VERSIE 1.0.0")).toBeTruthy();
	expect(screen.getByText("Alles wat op jou wacht, op één plek")).toBeTruthy();
	expect(mockOptions.title).toBe("Nieuw in Helm");
	expect(useShakeToReportBlocker).toHaveBeenCalled();
});

it("closes with Klaar", async () => {
	await renderSheet();
	await screen.findByText("VERSIE 1.0.0");
	const header = mockOptions.headerRight?.() ?? null;
	const { getByText } = await render(header as ReactElement, {
		wrapper: ({ children }) => (
			<LocaleProvider config={i18nConfig}>{children}</LocaleProvider>
		),
	});
	await fireEvent.press(getByText("Klaar"));
	expect(mockRouter.back).toHaveBeenCalled();
});

it("opens all versions with Instellingen underneath", async () => {
	await renderSheet();
	await fireEvent.press(await screen.findByText("Alle versies"));
	expect(mockRouter.back).toHaveBeenCalled();
	expect(mockRouter.push).toHaveBeenCalledWith(
		"/instellingen/wat-is-er-nieuw",
		{
			withAnchor: true,
		},
	);
});
