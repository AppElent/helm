import * as Sentry from "@sentry/react-native";

// A development build, not Expo Go: shake and screenshots are on.
jest.mock("expo", () => ({
	...jest.requireActual("expo"),
	isRunningInExpoGo: () => false,
}));

describe("Sentry init", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		jest.isolateModules(() => {
			require("./sentry");
		});
	});

	it("initializes once, before the processor, tag and shake listener", () => {
		const init = jest.mocked(Sentry.init);
		expect(init).toHaveBeenCalledTimes(1);
		const initOrder = init.mock.invocationCallOrder[0] ?? Infinity;
		for (const after of [
			Sentry.addEventProcessor,
			Sentry.setTag,
			Sentry.enableFeedbackOnShake,
		]) {
			const order = jest.mocked(after).mock.invocationCallOrder[0];
			expect(order).toBeGreaterThan(initOrder);
		}
		expect(Sentry.setTag).toHaveBeenCalledWith("app", "helm-mobile");
	});

	it("sends nothing from development runs and no PII", () => {
		const options = jest.mocked(Sentry.init).mock.calls[0]?.[0];
		// Jest runs with __DEV__, like Metro.
		expect(options).toMatchObject({
			enabled: false,
			sendDefaultPii: false,
			environment: "preview",
			tracePropagationTargets: [],
		});
	});

	it("hides name and email on the feedback form and registers its redaction", () => {
		expect(Sentry.feedbackIntegration).toHaveBeenCalledWith(
			expect.objectContaining({
				showName: false,
				showEmail: false,
				enableShakeToReport: false,
			}),
		);
		const processor = jest.mocked(Sentry.addEventProcessor).mock.calls[0]?.[0];
		const feedback = processor?.(
			{
				type: "feedback",
				contexts: { feedback: { message: "token Bearer abc" } },
			},
			{},
		);
		expect(feedback).toMatchObject({
			contexts: { feedback: { message: "token Bearer [Filtered]" } },
		});
	});

	it("localizes the form", () => {
		const { configureFeedbackLanguage } = require("./sentry");
		const integration = jest
			.mocked(Sentry.feedbackIntegration)
			.mock.results.at(-1)?.value;
		configureFeedbackLanguage("nl");
		expect(integration.options).toMatchObject({
			formTitle: "Probleem melden",
			submitButtonLabel: "Melding versturen",
		});
		configureFeedbackLanguage("en");
		expect(integration.options.formTitle).toBe("Report a problem");
	});
});
