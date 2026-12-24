import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { feedbackAvailable } from "../../../observability/sentry";
import {
	DISMISS_SETTLE_MS,
	holdShakeToReport,
	resetShakeToReportForTests,
} from "../../../observability/shake-to-report";
import { showActionSheet } from "../../../ui/action-sheet";
import { SettingsOverviewScreen } from "./settings-overview-screen";

jest.mock("../../../data/helm-data", () => ({
	useHelmData: () => ({ useRules: () => [] }),
}));
const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));
jest.mock("../language/language-setting", () => ({
	LanguageSetting: () => null,
}));
jest.mock("../../../ui/action-sheet", () => ({ showActionSheet: jest.fn() }));
jest.mock("../../../observability/sentry", () => ({
	feedbackAvailable: jest.fn(() => true),
	showFeedback: jest.fn(),
}));
const { showFeedback } = jest.requireMock("../../../observability/sentry");

/** Answers the kind action sheet with option `index` (0 problem, 1 improvement, 2 cancel). */
function pickKind(index: number) {
	jest
		.mocked(showActionSheet)
		.mockImplementation((sheet) => sheet.onSelect(index));
}

function renderSettings() {
	return render(
		<LocaleProvider config={i18nConfig}>
			<SettingsOverviewScreen />
		</LocaleProvider>,
	);
}

beforeEach(() => {
	jest.clearAllMocks();
	jest.useFakeTimers();
	resetShakeToReportForTests();
	jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
});

afterEach(() => {
	jest.useRealTimers();
});

it("closes Instellingen, then opens the form once it has gone", async () => {
	pickKind(1);
	// The Instellingen layout holds a blocker while it is mounted.
	const release = holdShakeToReport();
	await renderSettings();
	await fireEvent.press(
		screen.getByRole("button", { name: "Report a problem or idea" }),
	);
	expect(mockRouter.back).toHaveBeenCalled();
	await act(() => jest.advanceTimersByTime(DISMISS_SETTLE_MS * 3));
	// Still mounted (a slow dismissal): the form waits.
	expect(showFeedback).not.toHaveBeenCalled();

	await act(() => release());
	await act(() => jest.advanceTimersByTime(DISMISS_SETTLE_MS - 1));
	expect(showFeedback).not.toHaveBeenCalled();
	await act(() => jest.advanceTimersByTime(1));
	expect(showFeedback).toHaveBeenCalledTimes(1);
	expect(showFeedback).toHaveBeenCalledWith({
		kind: "improvement",
		entry: "settings",
		route: "/instellingen",
	});
	expect(Alert.alert).not.toHaveBeenCalled();
});

it("stays in Instellingen when the kind choice is cancelled", async () => {
	pickKind(2);
	await renderSettings();
	await fireEvent.press(
		screen.getByRole("button", { name: "Report a problem or idea" }),
	);
	expect(mockRouter.back).not.toHaveBeenCalled();
	expect(showFeedback).not.toHaveBeenCalled();
});

it("stays in Instellingen and shows the fallback when Sentry is off", async () => {
	jest.mocked(feedbackAvailable).mockReturnValueOnce(false);
	await renderSettings();
	await fireEvent.press(
		screen.getByRole("button", { name: "Report a problem or idea" }),
	);
	expect(mockRouter.back).not.toHaveBeenCalled();
	expect(showFeedback).not.toHaveBeenCalled();
	expect(Alert.alert).toHaveBeenCalledWith(
		"Reporting is not available here. Please try again later.",
	);
});
