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

	it("titles the form for the chosen kind and tags that report through the hook", () => {
		const hooks: Record<string, (event: { tags?: object }) => void> = {};
		jest.mocked(Sentry.getClient).mockReturnValue({
			getIntegrationByName: () => ({}),
			on: (name: string, hook: (event: { tags?: object }) => void) => {
				hooks[name] = hook;
			},
		} as unknown as ReturnType<typeof Sentry.getClient>);
		// A fresh instance: the shared registry may hold one from an earlier test.
		let mod: typeof import("./sentry") | undefined;
		jest.isolateModules(() => {
			mod = require("./sentry");
		});
		if (!mod) throw new Error("not loaded");
		const { configureFeedbackLanguage, showFeedback } = mod;
		const integration = jest
			.mocked(Sentry.feedbackIntegration)
			.mock.results.at(-1)?.value;
		const send = () => {
			const event: { tags?: object } = { tags: { app: "helm-mobile" } };
			hooks.beforeSendFeedback?.(event);
			return event.tags;
		};
		configureFeedbackLanguage("nl");
		showFeedback({
			kind: "improvement",
			entry: "item",
			route: "/item/[id]",
			itemId: "it_1",
		});
		expect(Sentry.showFeedbackForm).toHaveBeenCalledTimes(1);
		expect(integration.options).toMatchObject({
			formTitle: "Verbetering voorstellen",
			messageLabel: "Wat kan er beter?",
		});
		expect(send()).toEqual({
			app: "helm-mobile",
			feedback_kind: "improvement",
			feedback_entry: "item",
			route: "/item/[id]",
			item_id: "it_1",
		});
		// Kept for a retry: a failed send can be tried again.
		expect(send()).toMatchObject({ feedback_kind: "improvement" });
	});

	it("reports a shake as a problem with the screen on show, never the last choice", () => {
		const hooks: Record<string, (event: { tags?: object }) => void> = {};
		jest.mocked(Sentry.getClient).mockReturnValue({
			getIntegrationByName: () => ({}),
			on: (name: string, hook: (event: { tags?: object }) => void) => {
				hooks[name] = hook;
			},
		} as unknown as ReturnType<typeof Sentry.getClient>);
		let mod: typeof import("./sentry") | undefined;
		let shake: typeof import("./shake-to-report") | undefined;
		let emitter: typeof import("react-native").DeviceEventEmitter | undefined;
		let formVisible: jest.Mock | undefined;
		let managers:
			| {
					FeedbackFormManager: {
						isFormVisible: jest.Mock;
						show: () => void;
						hide: () => void;
					};
					ScreenshotButtonManager: {
						isFormVisible: jest.Mock;
						hide: () => void;
					};
			  }
			| undefined;
		let hideButton: jest.Mock | undefined;
		const showForm = jest.fn();
		const global = globalThis as { __DEV__?: boolean };
		const previous = global.__DEV__;
		// A release build: only there does shake report.
		global.__DEV__ = false;
		try {
			jest.isolateModules(() => {
				emitter = require("react-native").DeviceEventEmitter;
				managers = require("@sentry/react-native/dist/js/feedback/FeedbackFormManager");
				formVisible = managers?.FeedbackFormManager.isFormVisible;
				// Earlier loads wrapped these; start from plain ones.
				hideButton = jest.fn();
				if (managers) {
					managers.ScreenshotButtonManager.hide = hideButton;
					managers.FeedbackFormManager.show = showForm;
					managers.FeedbackFormManager.hide = jest.fn();
				}
				shake = require("./shake-to-report");
				shake?.resetShakeToReportForTests();
				mod = require("./sentry");
			});
		} finally {
			global.__DEV__ = previous;
		}
		if (!mod || !shake || !emitter) throw new Error("not loaded");
		const integration = jest
			.mocked(Sentry.feedbackIntegration)
			.mock.results.at(-1)?.value;
		mod.configureFeedbackLanguage("nl");
		// An improvement opened from the item menu, then closed without sending.
		mod.showFeedback({ kind: "improvement", entry: "item", itemId: "it_1" });
		mod.setFeedbackScreen(["(app)", "item", "[id]"], "/item/it_9");
		emitter.emit(shake.SHAKE_EVENT);
		expect(integration.options.formTitle).toBe("Probleem melden");
		const event: { tags?: object } = {};
		hooks.beforeSendFeedback?.(event);
		expect(event.tags).toEqual({
			feedback_kind: "problem",
			feedback_entry: "shake",
			route: "/item/[id]",
			item_id: "it_9",
		});
		// A shake while that report is still open keeps its kind and draft.
		mod.showFeedback({ kind: "improvement", entry: "item", itemId: "it_1" });
		formVisible?.mockReturnValueOnce(true);
		emitter.emit(shake.SHAKE_EVENT);
		const kept: { tags?: object } = {};
		hooks.beforeSendFeedback?.(kept);
		expect(kept.tags).toMatchObject({
			feedback_kind: "improvement",
			feedback_entry: "item",
		});
		expect(integration.options.formTitle).toBe("Verbetering voorstellen");
		if (!managers) throw new Error("not loaded");
		const button = managers.ScreenshotButtonManager;
		const tagsNow = () => {
			const event: { tags?: object } = {};
			hooks.beforeSendFeedback?.(event);
			return event.tags;
		};
		// So does a shake while its screenshot button waits.
		button.isFormVisible.mockReturnValueOnce(true);
		emitter.emit(shake.SHAKE_EVENT);
		expect(tagsNow()).toMatchObject({ feedback_kind: "improvement" });
		// However the form shows again over a waiting button (that shake, the
		// item menu, Settings), the button goes, so it never keeps a later
		// shake on this report.
		button.isFormVisible.mockReturnValueOnce(true);
		managers.FeedbackFormManager.show();
		expect(hideButton).toHaveBeenCalledTimes(1);
		// And a shake in the gap after the tap, with the button and form both
		// hidden while Sentry captures.
		button.isFormVisible.mockReturnValueOnce(true);
		button.hide();
		emitter.emit(shake.SHAKE_EVENT);
		expect(tagsNow()).toMatchObject({ feedback_kind: "improvement" });
		// Once the form is back and closed, a shake starts a fresh problem.
		managers.FeedbackFormManager.show();
		emitter.emit(shake.SHAKE_EVENT);
		expect(tagsNow()).toMatchObject({
			feedback_kind: "problem",
			feedback_entry: "shake",
		});

		// A show while the form still slides away waits for the slide, which
		// would otherwise unmount the form just shown; a shake meanwhile
		// keeps the report.
		jest.useFakeTimers();
		try {
			mod.showFeedback({ kind: "improvement", entry: "item", itemId: "it_1" });
			showForm.mockClear();
			managers.FeedbackFormManager.hide();
			managers.FeedbackFormManager.show();
			expect(showForm).not.toHaveBeenCalled();
			emitter.emit(shake.SHAKE_EVENT);
			expect(tagsNow()).toMatchObject({ feedback_kind: "improvement" });
			jest.advanceTimersByTime(250);
			expect(showForm).toHaveBeenCalledTimes(1);
		} finally {
			jest.useRealTimers();
		}

		// A language change keeps the open report's kind on its form.
		mod.configureFeedbackLanguage("en");
		expect(integration.options.formTitle).toBe("Suggest an improvement");
		shake.resetShakeToReportForTests();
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
