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
 * (APP-1834). A shake asks nothing first, so it reports a problem.
 */
export const feedbackTagger = createFeedbackTagger({
	kind: "problem",
	entry: "shake",
});

let feedbackLocale: Locale = "nl";

const feedback = Sentry.feedbackIntegration({
	// Started below through shake-to-report, which pauses it under a modal.
	enableShakeToReport: false,
	// The next form (a shake) asks about a problem again.
	onFormClose: () => {
		feedbackTagger.clear();
		applyKindCopy("problem");
	},
	onSubmitSuccess: () => applyKindCopy("problem"),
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

/** The form's copy in `locale`; app/_layout.tsx calls it on every change. */
export function configureFeedbackLanguage(locale: Locale) {
	feedbackLocale = locale;
	const text = PHONE_MESSAGES[locale].feedback;
	applyKindCopy("problem");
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
Sentry.addEventProcessor(feedbackTagger.process);
Sentry.setTag("app", SENTRY_SURFACES.mobile);
// Not in development: the form could not send, and shake opens the dev menu.
if (feedbackAvailable()) startShakeToReport();
