/**
 * Sentry settings and privacy passes shared by the web app and the iPhone
 * app (docs/standards/sentry-monitoring.md). The Sentry shapes are
 * structural, so core stays SDK-free; `@sentry/react`, `@sentry/cloudflare`
 * and `@sentry/react-native` events fit them.
 */

/**
 * DSN of the `helm` Sentry project (org `appelent`). Public client
 * configuration, not a credential: it only accepts events. Developer Home's
 * incident inbox forwards production Convex failures to the same DSN
 * (docs/runbooks/sentry.md).
 */
export const SENTRY_DSN =
	"https://b0d89d16c5444fecd9bb2557dd09d072@o4504753234051072.ingest.us.sentry.io/4512521425321984";

/** The upload target of source maps and debug symbols; matches the DSN. */
export const SENTRY_ORG = "appelent";
export const SENTRY_PROJECT = "helm";

/** Surface tags (`app=`), one per place errors originate. */
export const SENTRY_SURFACES = {
	web: "helm-web",
	webServer: "helm-web-server",
	mobile: "helm-mobile",
} as const;

/** Production samples a fifth of traces; every other environment keeps all. */
export function sentryTracesSampleRate(
	environment: string | undefined,
): number {
	return environment === "production" ? 0.2 : 1;
}

// Core compiles without DOM or Node types; every runtime Helm runs on has URL.
declare const URL: new (url: string) => { hostname: string };

/**
 * Local runs send nothing, even a production bundle under Wrangler's local
 * preview. Parses the hostname; never searches the whole URL for "localhost".
 */
export function isLocalReportingUrl(url: string): boolean {
	let hostname: string;
	try {
		hostname = new URL(url).hostname.toLowerCase();
	} catch {
		return false;
	}
	return (
		hostname === "localhost" ||
		hostname.endsWith(".localhost") ||
		hostname === "[::1]" ||
		hostname === "0.0.0.0" ||
		/^127\.\d+\.\d+\.\d+$/.test(hostname)
	);
}

type ReportBreadcrumb = {
	category?: string;
	message?: string;
	data?: { [key: string]: unknown };
};

type ReportEvent = {
	type?: string;
	breadcrumbs?: ReportBreadcrumb[];
	message?: string;
	user?: { id?: string | number };
	request?: { method?: string; url?: string };
	extra?: unknown;
	contexts?: { [key: string]: unknown };
	exception?: {
		values?: {
			value?: string;
			stacktrace?: { frames?: { vars?: unknown }[] };
		}[];
	};
};

/**
 * Interaction breadcrumbs name the element a person tapped or clicked by its
 * accessible name, and Helm's carry item titles, questions and answers. None
 * of them leave the device: `ui.click` and `ui.input` on the web, `touch` and
 * `ui.multiClick` on the phone.
 */
function isInteractionBreadcrumb(category: string | undefined): boolean {
	return (
		category === "touch" ||
		category === "ui.click" ||
		category === "ui.input" ||
		category === "ui.multiClick"
	);
}

const BREADCRUMB_DATA_KEYS = [
	"url",
	"method",
	"status_code",
	"from",
	"to",
	"state",
];

/** Redact credentials and identifiers even with default PII off. */
export function sanitizeText(value: string): string {
	return value
		.replace(/Bearer\s+[^\s"']+/gi, "Bearer [Filtered]")
		.replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, "[Filtered]")
		.replace(/\b(?:sk|pk|rk)_(?:live|test)_[\w]+/g, "[Filtered]")
		.replace(
			/\b(?:gh[pousr]|github_pat|lin_api|lin_oauth)_[\w]+/g,
			"[Filtered]",
		)
		.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[Filtered]")
		.replace(
			/([?&](?:token|key|password|secret|email|code|state|authorization)=)[^&#\s]*/gi,
			"$1[Filtered]",
		);
}

/**
 * Without query or hash, each path segment decoded first, so `%40` or
 * `%2E` cannot hide an email. A segment that will not decode is dropped
 * whole: what it hides cannot be checked.
 */
export function sanitizeUrl(url: string): string {
	const bare = url.split(/[?#]/)[0] ?? url;
	const decoded = bare
		.split("/")
		.map((segment) => {
			try {
				return decodeURIComponent(segment);
			} catch {
				return "[Filtered]";
			}
		})
		.join("/");
	return sanitizeText(decoded);
}

export function sanitizeBreadcrumb<T extends ReportBreadcrumb>(
	breadcrumb: T,
): T | null {
	// Console output can contain whole Convex payloads.
	if (breadcrumb.category === "console") return null;
	if (isInteractionBreadcrumb(breadcrumb.category)) return null;
	return {
		...breadcrumb,
		message: breadcrumb.message ? sanitizeText(breadcrumb.message) : undefined,
		// Structural network and navigation fields only, never bodies or params.
		data: breadcrumb.data
			? Object.fromEntries(
					Object.entries(breadcrumb.data)
						.filter(([key]) => BREADCRUMB_DATA_KEYS.includes(key))
						.map(([key, value]) => [
							key,
							typeof value === "string" ? sanitizeUrl(value) : value,
						]),
				)
			: undefined,
	};
}

/** `beforeSend`: the opaque user id only, no extras, locals or query strings. */
export function sanitizeEvent<T extends ReportEvent>(event: T): T {
	const report: ReportEvent = event;
	if (report.user)
		report.user = report.user.id ? { id: report.user.id } : undefined;
	if (report.request) {
		report.request = {
			method: report.request.method,
			url: report.request.url ? sanitizeUrl(report.request.url) : undefined,
		};
	}
	delete report.extra;
	// Breadcrumbs merged in after `beforeBreadcrumb` ran (the native SDK's own)
	// get the same pass.
	if (report.breadcrumbs) {
		report.breadcrumbs = report.breadcrumbs.flatMap((breadcrumb) => {
			const kept = sanitizeBreadcrumb(breadcrumb);
			return kept ? [kept] : [];
		});
	}
	if (report.message) report.message = sanitizeText(report.message);
	for (const exception of report.exception?.values ?? []) {
		if (exception.value) exception.value = sanitizeText(exception.value);
		for (const frame of exception.stacktrace?.frames ?? []) delete frame.vars;
	}
	return event;
}

/**
 * Feedback events skip `beforeSend`, so the text a person typed gets its own
 * pass. Register it with `Sentry.addEventProcessor` next to `Sentry.init`.
 * Every other event is returned untouched: the error hooks own those.
 */
export function sanitizeFeedbackEvent<T extends ReportEvent>(event: T): T {
	if (event.type !== "feedback") return event;
	const feedback = event.contexts?.feedback as
		| { message?: string; url?: string; contact_email?: string; name?: string }
		| undefined;
	if (feedback) {
		if (feedback.message) feedback.message = sanitizeText(feedback.message);
		if (feedback.url) feedback.url = sanitizeUrl(feedback.url);
		delete feedback.contact_email;
		delete feedback.name;
	}
	return sanitizeEvent(event);
}
