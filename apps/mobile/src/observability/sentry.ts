/**
 * The phone's one Sentry client (docs/standards/sentry-monitoring.md),
 * imported first by app/_layout.tsx so it runs before anything renders.
 * Development runs (Metro, __DEV__) never report.
 */
import {
	createFeedbackTagger,
	type FeedbackContext,
	type FeedbackKind,
	feedbackFormCopy,
	itemIdFromPath,
} from "@helm/core/feedback";
import type { Locale } from "@helm/core/i18n";
import { PHONE_MESSAGES } from "@helm/core/messages";
import {
	SENTRY_DSN,
	SENTRY_SURFACES,
	sanitizeBreadcrumb,
	sanitizeEvent,
	sanitizeFeedbackEvent,
	sentryTracesSampleRate,
} from "@helm/core/observability";
import * as Sentry from "@sentry/react-native";
// Not exported from the package root; the SDK's own shake handler uses it.
import {
	BACKGROUND_ANIMATION_DURATION,
	FeedbackFormManager,
	ScreenshotButtonManager,
	SLIDE_ANIMATION_DURATION,
} from "@sentry/react-native/dist/js/feedback/FeedbackFormManager";
import { isRunningInExpoGo } from "expo";
import * as ImagePicker from "expo-image-picker";
import * as Updates from "expo-updates";
import { startShakeToReport } from "./shake-to-report";

/** Expo Go has no native Sentry module: no shake, screenshots or replay. */
const native = !isRunningInExpoGo();
/** The update channel names the deployment: `preview`, `production`, `development`. */
const environment = Updates.channel || (__DEV__ ? "development" : "production");
const enabled = !__DEV__;

/**
 * Puts each report's kind, screen and item on its feedback event only
 * (APP-1834), through the client's `beforeSendFeedback` hook. Sentry's form
 * provider replaces the integration's `onFormClose`, so Helm never learns of
 * a close: every way in sets the context afresh instead (`showFeedback`, and
 * `shaken` for a shake).
 */
export const feedbackTagger = createFeedbackTagger();

let feedbackLocale: Locale = "nl";
/** The screen on show, for a shake: a template (`/(app)/item/[id]`) and the item. */
let screen: { route?: string; itemId?: string } = {};

const feedback = Sentry.feedbackIntegration({
	// Started below through shake-to-report, which pauses it under a modal.
	enableShakeToReport: false,
	enableScreenshot: true,
	enableTakeScreenshot: native,
	imagePicker: {
		async launchImageLibraryAsync(options) {
			const result = await ImagePicker.launchImageLibraryAsync(options);
			return {
				assets: result.assets?.map((asset) => ({
					uri: asset.uri,
					fileName: "feedback-screenshot",
					base64: asset.base64 ?? undefined,
				})),
			};
		},
	},
	showName: false,
	showEmail: false,
	isNameRequired: false,
	isEmailRequired: false,
	useSentryUser: { name: "", email: "" },
});

let formKind: FeedbackKind = "problem";

/** The form's copy in `locale`; app/_layout.tsx calls it on every change. */
export function configureFeedbackLanguage(locale: Locale) {
	feedbackLocale = locale;
	const text = PHONE_MESSAGES[locale].feedback;
	// Every way in applies its own kind; a form open or waiting on its
	// screenshot keeps the kind it was opened for.
	applyKindCopy(formKind);
	Object.assign(feedback.options, {
		submitButtonLabel: text.submit,
		cancelButtonLabel: text.cancel,
		addScreenshotButtonLabel: text.add,
		captureScreenshotButtonLabel: text.take,
		removeScreenshotButtonLabel: text.remove,
		isRequiredLabel: text.required,
		genericError: text.error,
		successMessageText: text.success,
		errorTitle: text.report,
		formError: text.error,
		captureScreenshotError: text.error,
	});
	Object.assign(feedback.screenshotButtonOptions, {
		triggerLabel: text.take,
		triggerAriaLabel: text.take,
	});
}

/** The form's title and question for one kind of report. */
function applyKindCopy(kind: FeedbackKind) {
	formKind = kind;
	const copy = feedbackFormCopy(PHONE_MESSAGES[feedbackLocale].feedback, kind);
	Object.assign(feedback.options, {
		formTitle: copy.title,
		messageLabel: copy.message,
		messagePlaceholder: copy.description,
	});
}

/**
 * Opens the feedback form for the kind of report the person picked, with
 * that kind, the screen and the item as tags. Check `feedbackAvailable`
 * first.
 */
export function showFeedback(context: FeedbackContext) {
	feedbackTagger.set(context);
	applyKindCopy(context.kind);
	Sentry.showFeedbackForm();
}

/** app/_layout.tsx keeps this current: the screen a shake reports from. */
export function setFeedbackScreen(segments: string[], pathname: string) {
	screen = {
		route: `/${segments.join("/")}`,
		itemId: itemIdFromPath(pathname),
	};
}

/**
 * When a capture taken from the form gives up waiting for Sentry to show
 * the form again (it always does, unless the native capture throws).
 */
const CAPTURE_TIMEOUT_MS = 5000;
let captureUntil = 0;
/** How long Sentry's form takes to slide away, with a margin. */
const HIDE_MS =
	Math.max(SLIDE_ANIMATION_DURATION, BACKGROUND_ANIMATION_DURATION) + 50;
let hidingUntil = 0;
let reshow: ReturnType<typeof setTimeout> | undefined;

/**
 * Follows the screenshot Sentry takes for a report. The form hides, a
 * screenshot button shows; its tap hides that button too, waits 100 ms,
 * captures, and only then shows the form again. Neither manager is visible
 * in that gap, so Helm marks it itself: from the tap until the form shows.
 */
function watchScreenshotCapture() {
	try {
		const hide = ScreenshotButtonManager.hide.bind(ScreenshotButtonManager);
		const show = FeedbackFormManager.show.bind(FeedbackFormManager);
		const hideForm = FeedbackFormManager.hide.bind(FeedbackFormManager);
		ScreenshotButtonManager.hide = () => {
			if (ScreenshotButtonManager.isFormVisible()) {
				captureUntil = Date.now() + CAPTURE_TIMEOUT_MS;
			}
			hide();
		};
		// However the form shows again (the capture, a shake, the item menu
		// or Settings), a screenshot button still waiting goes: left behind,
		// it would keep the next shake on this report's tags.
		//
		// A hide slides the form away and only then unmounts it, so a show
		// within that slide would be undone by it, leaving the form marked
		// open but gone. The show waits for the slide instead.
		const showNow = () => {
			reshow = undefined;
			captureUntil = 0;
			if (ScreenshotButtonManager.isFormVisible()) hide();
			show();
		};
		FeedbackFormManager.hide = () => {
			if (reshow) clearTimeout(reshow);
			reshow = undefined;
			hidingUntil = Date.now() + HIDE_MS;
			hideForm();
		};
		FeedbackFormManager.show = () => {
			const wait = hidingUntil - Date.now();
			if (wait <= 0) return showNow();
			// Still part of the same report: a shake meanwhile keeps it.
			captureUntil = Math.max(captureUntil, hidingUntil);
			if (!reshow) reshow = setTimeout(showNow, wait);
		};
	} catch {
		// The SDK moved these: a shake then always starts a fresh report.
	}
}

/**
 * Whether a report is in progress: its form is on screen, its screenshot
 * button waits for a tap, or its screenshot is being captured. The shake
 * then shows the form again, which also hides a waiting button.
 */
function reportInProgress(): boolean {
	try {
		return (
			FeedbackFormManager.isFormVisible() ||
			ScreenshotButtonManager.isFormVisible() ||
			Date.now() < captureUntil
		);
	} catch {
		return false;
	}
}

/**
 * A shake asks nothing first: it reports a problem with the screen on show.
 * A shake while a report is in progress only shows that report again, draft
 * and all, so its kind stays.
 */
function shaken() {
	if (reportInProgress()) return;
	feedbackTagger.set({ kind: "problem", entry: "shake", ...screen });
	applyKindCopy("problem");
}

/**
 * Whether the feedback form can open: Sentry on, in a build with its module,
 * with the feedback integration set up. `showFeedbackForm` never throws, so
 * this is the only way to know.
 */
export function feedbackAvailable(): boolean {
	return (
		enabled &&
		native &&
		Boolean(Sentry.getClient()?.getIntegrationByName("MobileFeedback"))
	);
}

Sentry.init({
	dsn: SENTRY_DSN,
	environment,
	enabled,
	sendDefaultPii: false,
	tracesSampleRate: sentryTracesSampleRate(environment),
	enableNativeFramesTracking: native,
	enableAutoConsoleLogs: false,
	attachScreenshot: false,
	attachViewHierarchy: false,
	// Convex uses a websocket, not tracing headers; send none to Clerk or others.
	tracePropagationTargets: [],
	beforeSend: sanitizeEvent,
	beforeSendTransaction: sanitizeEvent,
	beforeBreadcrumb: sanitizeBreadcrumb,
	integrations: [
		Sentry.expoRouterIntegration({ enableTimeToInitialDisplay: native }),
		feedback,
	],
});

// Feedback events skip beforeSend; redact what a person typed separately.
Sentry.addEventProcessor(sanitizeFeedbackEvent);
// Synchronous inside captureFeedback, so the tags belong to that report.
Sentry.getClient()?.on("beforeSendFeedback", (event) =>
	feedbackTagger.tag(event),
);
Sentry.setTag("app", SENTRY_SURFACES.mobile);
// Not in development: the form could not send, and shake opens the dev menu.
if (feedbackAvailable()) {
	watchScreenshotCapture();
	startShakeToReport(shaken);
}
