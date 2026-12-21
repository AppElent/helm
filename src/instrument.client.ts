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

const options = sentryOptions();

Sentry.init({
	...options,
	enabled: options.enabled && !isLocalReportingUrl(window.location.href),
	// Same-origin requests only; never Clerk, Convex or other third parties.
	tracePropagationTargets: [/^\/(?!\/)/],
	integrations: (defaults) => [
		...withoutConsole(defaults),
		// Opened from Settings → Report a problem (src/lib/observability/feedback.ts).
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
Sentry.setTag("app", SENTRY_SURFACES.web);
