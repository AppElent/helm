/**
 * The Worker entry (wrangler.jsonc `main`): TanStack Start inside Sentry's
 * Cloudflare wrapper, except for local requests, which Wrangler serves with
 * production bindings too and which must never report. `GET /version` is
 * answered first (src/lib/release/version.ts).
 */
import { isLocalReportingUrl, SENTRY_SURFACES } from "@helm/core/observability";
import * as Sentry from "@sentry/cloudflare";
import handler from "@tanstack/react-start/server-entry";
import { sentryOptions, withoutConsole } from "./lib/observability/config";
import { versionResponse } from "./lib/release/version";

/** The Worker's bindings and context; Helm reads neither here. */
export type Env = Record<string, unknown>;
export type ExecutionContext = {
	waitUntil(promise: Promise<unknown>): void;
	passThroughOnException(): void;
};

const instrumented = Sentry.withSentry(
	() => ({
		...sentryOptions(),
		integrations: withoutConsole,
		// Never send trace headers to Clerk, Convex or Linear.
		tracePropagationTargets: [],
	}),
	{
		async fetch(request: Request, _env: Env, _ctx: ExecutionContext) {
			Sentry.setTag("app", SENTRY_SURFACES.webServer);
			const response = await handler.fetch(request);
			// Start may turn a thrown SSR error into a 500 response instead.
			if (response.status >= 500) {
				Sentry.captureMessage("TanStack Start returned a server error", {
					level: "error",
					tags: { status: response.status },
				});
			}
			return response;
		},
	},
);

export default {
	fetch(request: Request, env: Env, ctx: ExecutionContext) {
		// Answered before the app router, which would serve the HTML shell.
		const version = versionResponse(request);
		if (version) return Promise.resolve(version);
		if (isLocalReportingUrl(request.url)) return handler.fetch(request);
		return instrumented.fetch(request, env, ctx);
	},
};
