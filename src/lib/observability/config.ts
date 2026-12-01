import {
	SENTRY_DSN,
	sanitizeBreadcrumb,
	sanitizeEvent,
	sentryTracesSampleRate,
} from "@helm/core/observability";

/**
 * Stamped by vite.config.ts from the deployment being built (the Wrangler
 * environment), never from the build mode. A check-only CI build says `ci`.
 */
const environment = import.meta.env.VITE_SENTRY_ENVIRONMENT;

/** Options the Worker and the browser share; each adds its own on top. */
export function sentryOptions() {
	return {
		dsn: SENTRY_DSN,
		// The dev server and the Playwright build never report.
		enabled: !import.meta.env.DEV && environment !== "ci",
		environment,
		release: import.meta.env.VITE_SENTRY_RELEASE,
		// Sentry 11 replaced sendDefaultPii; collect nothing personal.
		dataCollection: {
			userInfo: false,
			cookies: false,
			httpHeaders: false,
			httpBodies: [],
			urlQueryParams: false,
			stackFrameVariables: false,
			databaseQueryData: false,
			queues: false,
			graphQL: { document: false, variables: false },
			genAI: { inputs: false, outputs: false },
		},
		tracesSampleRate: sentryTracesSampleRate(environment),
		beforeSend: sanitizeEvent,
		beforeSendTransaction: sanitizeEvent,
		beforeBreadcrumb: sanitizeBreadcrumb,
	};
}

/** Console output can carry whole Convex payloads; never record it. */
export function withoutConsole<T extends { name: string }>(
	integrations: T[],
): T[] {
	return integrations.filter((integration) => integration.name !== "Console");
}
