import * as Sentry from "@sentry/react-native";

// A development build, not Expo Go: shake and screenshots are on.
jest.mock("expo", () => ({
	...jest.requireActual("expo"),
	isRunningInExpoGo: () => false,
}));

/** Loads the module fresh, as a development run or a release build. */
function load(dev: boolean) {
	const global = globalThis as { __DEV__?: boolean };
	const previous = global.__DEV__;
	global.__DEV__ = dev;
	try {
		jest.isolateModules(() => {
			require("./sentry");
		});
	} finally {
		global.__DEV__ = previous;
	}
}

describe("Sentry init in a release build", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		load(false);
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

	it("reports to the update channel's environment, without PII", () => {
		expect(jest.mocked(Sentry.init).mock.calls[0]?.[0]).toMatchObject({
			enabled: true,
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

describe("Sentry init in a development run", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		load(true);
	});

	it("sends nothing and leaves shake to the dev menu", () => {
		expect(jest.mocked(Sentry.init).mock.calls[0]?.[0]).toMatchObject({
			enabled: false,
		});
		expect(Sentry.enableFeedbackOnShake).not.toHaveBeenCalled();
	});
});
