import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import {
	SENTRY_ORG,
	SENTRY_PROJECT,
} from "./packages/core/src/observability.ts";
import { helmMcpViews } from "./src/lib/mcp/views/vitePlugin.ts";

/** `apps/mobile/app.json` holds the one version for web and iOS. */
function appVersion(): string {
	return JSON.parse(
		readFileSync(new URL("./apps/mobile/app.json", import.meta.url), "utf8"),
	).expo.version;
}

function commit(): string {
	if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
	try {
		return execFileSync("git", ["rev-parse", "HEAD"], {
			encoding: "utf8",
		}).trim();
	} catch {
		return "unknown";
	}
}

/**
 * The deployment being built names the Sentry environment, never the build
 * mode: the Wrangler environment (CLOUDFLARE_ENV) the deploy builds for.
 * A check-only CI build sets VITE_SENTRY_ENVIRONMENT=ci, which never reports.
 */
function sentryEnvironment(): string {
	if (process.env.VITE_SENTRY_ENVIRONMENT)
		return process.env.VITE_SENTRY_ENVIRONMENT;
	const target = process.env.CLOUDFLARE_ENV;
	if (!target) return "production";
	return target === "pr" ? "preview" : target;
}

export default defineConfig(({ command, mode }) => {
	// The e2e mode skips sign-in (src/lib/env.ts); it must never be built.
	if (command === "build" && mode === "e2e") {
		throw new Error("--mode e2e is for the Playwright dev server only.");
	}
	const version = appVersion();
	const sha = commit();
	const release =
		process.env.SENTRY_RELEASE || `helm@${version}+${sha.slice(0, 7)}`;
	return {
		define: {
			// Read by GET /version (src/lib/release/version.ts).
			"import.meta.env.VITE_APP_VERSION": JSON.stringify(version),
			"import.meta.env.VITE_GIT_COMMIT": JSON.stringify(sha),
			"import.meta.env.VITE_BUILT_AT": JSON.stringify(new Date().toISOString()),
			"import.meta.env.VITE_SENTRY_RELEASE": JSON.stringify(release),
			"import.meta.env.VITE_SENTRY_ENVIRONMENT": JSON.stringify(
				sentryEnvironment(),
			),
		},
		// Hidden: uploaded to Sentry, never referenced from the bundle. The
		// deploy deletes the client maps before the Worker goes live.
		build: { sourcemap: "hidden" },
		plugins: [
			cloudflare({ viteEnvironment: { name: "ssr" } }),
			tailwindcss(),
			tanstackStart(),
			viteReact(),
			helmMcpViews(),
			// Uploads only with SENTRY_AUTH_TOKEN (deploys); check builds skip it.
			sentryVitePlugin({
				org: SENTRY_ORG,
				project: SENTRY_PROJECT,
				authToken: process.env.SENTRY_AUTH_TOKEN,
				disable: !process.env.SENTRY_AUTH_TOKEN,
				release: { name: release },
				sourcemaps: {
					assets: ["dist/**/*.map", "dist/**/*.js"],
					filesToDeleteAfterUpload: ["dist/client/**/*.map"],
				},
				telemetry: false,
			}),
		],
	};
});
