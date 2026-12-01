import * as Sentry from "@sentry/react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";
import { i18nConfig, LocaleProvider } from "../../../i18n";
import { feedbackAvailable } from "../../../observability/sentry";
import { DISMISS_SETTLE_MS } from "../../../observability/shake-to-report";
import { SettingsOverviewScreen } from "./settings-overview-screen";

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));
jest.mock("../language/language-setting", () => ({
	LanguageSetting: () => null,
}));
jest.mock("../../../observability/sentry", () => ({
	feedbackAvailable: jest.fn(() => true),
}));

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
	jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
});

afterEach(() => {
	jest.useRealTimers();
});

it("closes Instellingen, then opens the feedback form", async () => {
	await renderSettings();
	await fireEvent.press(
		screen.getByRole("button", { name: "Report a problem" }),
	);
	expect(mockRouter.back).toHaveBeenCalled();
	expect(Sentry.showFeedbackForm).not.toHaveBeenCalled();
	await act(() => jest.advanceTimersByTime(DISMISS_SETTLE_MS));
	expect(Sentry.showFeedbackForm).toHaveBeenCalledTimes(1);
	expect(Alert.alert).not.toHaveBeenCalled();
});

it("shows the fallback when opening the form throws", async () => {
	jest.mocked(Sentry.showFeedbackForm).mockImplementationOnce(() => {
		throw new Error("Unavailable");
	});
	await renderSettings();
	await fireEvent.press(
		screen.getByRole("button", { name: "Report a problem" }),
	);
	await act(() => jest.advanceTimersByTime(DISMISS_SETTLE_MS));
	expect(Alert.alert).toHaveBeenCalledWith(
		"Reporting a problem is not available here. Please try again later.",
	);
});

it("stays in Instellingen and shows the fallback when Sentry is off", async () => {
	jest.mocked(feedbackAvailable).mockReturnValueOnce(false);
	await renderSettings();
	await fireEvent.press(
		screen.getByRole("button", { name: "Report a problem" }),
	);
	expect(mockRouter.back).not.toHaveBeenCalled();
	expect(Sentry.showFeedbackForm).not.toHaveBeenCalled();
	expect(Alert.alert).toHaveBeenCalledWith(
		"Reporting a problem is not available here. Please try again later.",
	);
});
