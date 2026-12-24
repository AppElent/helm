/**
 * The browser's one Sentry client, initialized before hydration
 * (src/client.tsx imports this first). Local URLs never report, even a
 * production bundle in a Wrangler preview.
 */
import {
	isLocalReportingUrl,
	SENTRY_SURFACES,
	sanitizeFeedbackEvent,
} from "@helm/core/observability";
import * as Sentry from "@sentry/react";
import { sentryOptions, withoutConsole } from "./lib/observability/config";
import { feedbackTagger } from "./lib/observability/feedback";

const options = sentryOptions();

Sentry.init({
	...options,
	enabled: options.enabled && !isLocalReportingUrl(window.location.href),
	// Same-origin requests only; never Clerk, Convex or other third parties.
	tracePropagationTargets: [/^\/(?!\/)/],
	integrations: (defaults) => [
		...withoutConsole(defaults),
		// Opened from Melden in the navigation and from Settings
		// (src/features/feedback/ReportDialog.tsx).
		Sentry.feedbackIntegration({
			autoInject: false,
			showName: false,
			showEmail: false,
			isNameRequired: false,
			isEmailRequired: false,
			enableScreenshot: true,
			useSentryUser: { name: "", email: "" },
		}),
	],
});

// Feedback events skip beforeSend; redact what a person typed separately.
Sentry.addEventProcessor(sanitizeFeedbackEvent);
// Each report's kind, page and item, on that feedback event only (APP-1834).
// The hook runs synchronously inside captureFeedback, before any processor.
Sentry.getClient()?.on("beforeSendFeedback", (event) =>
	feedbackTagger.tag(event),
);
Sentry.setTag("app", SENTRY_SURFACES.web);
