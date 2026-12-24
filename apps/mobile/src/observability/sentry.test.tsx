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

	it("titles the form for the chosen kind and tags only that report", () => {
		// A fresh instance: the shared registry may hold one from an earlier test.
		let mod: typeof import("./sentry") | undefined;
		jest.isolateModules(() => {
			mod = require("./sentry");
		});
		if (!mod) throw new Error("not loaded");
		const { configureFeedbackLanguage, showFeedback, feedbackTagger } = mod;
		const integration = jest
			.mocked(Sentry.feedbackIntegration)
			.mock.results.at(-1)?.value;
		const options = jest
			.mocked(Sentry.feedbackIntegration)
			.mock.calls.at(-1)?.[0];
		configureFeedbackLanguage("nl");
		showFeedback({
			kind: "improvement",
			entry: "item",
			route: "/item/it_1",
			itemId: "it_1",
		});
		expect(Sentry.showFeedbackForm).toHaveBeenCalledTimes(1);
		expect(integration.options).toMatchObject({
			formTitle: "Verbetering voorstellen",
			messageLabel: "Wat kan er beter?",
		});
		expect(feedbackTagger.process({ type: "feedback" }).tags).toEqual({
			feedback_kind: "improvement",
			feedback_entry: "item",
			route: "/item/it_1",
			item_id: "it_1",
		});

		// Closed without sending: the next shake asks about a problem.
		showFeedback({ kind: "improvement", entry: "item" });
		options?.onFormClose?.();
		expect(integration.options.formTitle).toBe("Probleem melden");
		expect(feedbackTagger.process({ type: "feedback" }).tags).toEqual({
			feedback_kind: "problem",
			feedback_entry: "shake",
		});
		expect(feedbackTagger.process({ type: "error" }).tags).toBeUndefined();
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
