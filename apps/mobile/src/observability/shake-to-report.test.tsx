import * as Sentry from "@sentry/react-native";
import {
	DISMISS_SETTLE_MS,
	holdShakeToReport,
	resetShakeToReportForTests,
	startShakeToReport,
	whenNothingPresented,
} from "./shake-to-report";

beforeEach(() => {
	jest.clearAllMocks();
	jest.useFakeTimers();
	resetShakeToReportForTests();
});

afterEach(() => {
	jest.useRealTimers();
});

it("listens only while nothing is presented, and after the dismissal settles", () => {
	startShakeToReport();
	expect(Sentry.enableFeedbackOnShake).toHaveBeenCalledTimes(1);

	const release = holdShakeToReport();
	expect(Sentry.disableFeedbackOnShake).toHaveBeenCalledTimes(1);
	release();
	release(); // idempotent
	jest.advanceTimersByTime(DISMISS_SETTLE_MS - 1);
	expect(Sentry.enableFeedbackOnShake).toHaveBeenCalledTimes(1);
	jest.advanceTimersByTime(1);
	expect(Sentry.enableFeedbackOnShake).toHaveBeenCalledTimes(2);
});

it("waits for every blocker before listening again", () => {
	startShakeToReport();
	const first = holdShakeToReport();
	const second = holdShakeToReport();
	first();
	jest.advanceTimersByTime(DISMISS_SETTLE_MS);
	expect(Sentry.enableFeedbackOnShake).toHaveBeenCalledTimes(1);
	second();
	jest.advanceTimersByTime(DISMISS_SETTLE_MS);
	expect(Sentry.enableFeedbackOnShake).toHaveBeenCalledTimes(2);
});

it("never listens before it is started", () => {
	holdShakeToReport()();
	jest.advanceTimersByTime(DISMISS_SETTLE_MS);
	expect(Sentry.enableFeedbackOnShake).not.toHaveBeenCalled();
});

it("opens at once when nothing is presented", () => {
	const open = jest.fn();
	whenNothingPresented(open);
	expect(open).toHaveBeenCalledTimes(1);
});
