/**
 * What a deployed Worker runs, for `GET /version` (docs/standards/releases.md):
 * developer-home's fleet status reads it daily and the changelog takes the web
 * stage from it. vite.config.ts inlines every value at build time.
 */
export const VERSION_PATH = "/version";

export type VersionInfo = {
	app: "helm";
	/** SemVer from apps/mobile/app.json, the one version for web and iOS. */
	version: string;
	/** Full commit SHA of the build, or "unknown" outside git. */
	commit: string;
	/** `production`, `staging` or `preview`: the Wrangler environment built for. */
	environment: string;
	/** When the bundle was built; in CI that is the deploy job. */
	deployedAt: string;
	/** The Sentry release, `helm@<version>+<short sha>`. */
	release: string;
	/** The Convex deployment the bundle calls, or null without a Convex URL. */
	convex: string | null;
};

export function versionInfo(): VersionInfo {
	return {
		app: "helm",
		version: import.meta.env.VITE_APP_VERSION ?? "unknown",
		commit: import.meta.env.VITE_GIT_COMMIT ?? "unknown",
		environment: import.meta.env.VITE_SENTRY_ENVIRONMENT ?? "unknown",
		deployedAt: import.meta.env.VITE_BUILT_AT ?? "unknown",
		release: import.meta.env.VITE_SENTRY_RELEASE ?? "unknown",
		convex: convexDeployment(import.meta.env.VITE_CONVEX_URL),
	};
}

/** Answers `GET` or `HEAD /version`; undefined for every other request. */
export function versionResponse(request: Request): Response | undefined {
	if (new URL(request.url).pathname !== VERSION_PATH) return undefined;
	if (request.method !== "GET" && request.method !== "HEAD") return undefined;
	return new Response(
		request.method === "HEAD" ? null : JSON.stringify(versionInfo()),
		{
			headers: {
				"content-type": "application/json; charset=utf-8",
				"cache-control": "no-store",
				"access-control-allow-origin": "*",
			},
		},
	);
}

/** The deployment name, e.g. `patient-shrimp-973`, from a Convex client URL. */
export function convexDeployment(url: string | undefined): string | null {
	if (!url) return null;
	try {
		return new URL(url).hostname.split(".")[0] || null;
	} catch {
		return null;
	}
}
