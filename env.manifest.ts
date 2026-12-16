/**
 * Every environment variable Helm reads, and who reads it. Values live in
 * Infisical (`/` shared, `/helm` overrides); routing is the shared model in
 * docs/standards/environments.md.
 *
 * Convex: dev `patient-shrimp-973`, production `laudable-seal-93` (EU Ireland).
 *
 * Staging (helm-stg.appelent.nl) is the standard: a frontend on the production
 * Convex deployment, from Infisical `prod` (APP-1076). It has no
 * `convex.deployments.staging`, so no Convex variables and no deploy key reach
 * it; only the production deploy changes the backend.
 *
 * Dev is the shared dev backend: `.github/workflows/convex-dev.yml` pushes
 * main's functions to patient-shrimp-973 after each backend merge, with a dev:
 * deploy key from Infisical `dev` in the `dev` GitHub Environment (APP-1127).
 */
import type { EnvironmentEntry } from "./scripts/lib/env/types.ts";

export const ENV_CONFIG = {
	appName: "helm",
	source: { paths: ["/", "/helm"] },
	convex: {
		project: "eric-jansen:helm",
		deployments: {
			dev: "patient-shrimp-973",
			production: "laudable-seal-93",
		},
	},
	worker: { name: "helm" },
	mobile: { path: "apps/mobile" },
	github: { repository: "AppElent/helm" },
} as const;

export const ENVIRONMENTS = [
	"local",
	"dev",
	"preview",
	"staging",
	"production",
] as const;

const WEB = ["local", "preview", "staging", "production"];
const WEB_DEPLOYED = ["preview", "staging", "production"];
const APP = ["staging", "production"];
// The installed app: local and dev land on EAS development (Helm Dev builds).
const APP_BUILD = ["local", "dev", ...APP];
// Deployments with their own Convex backend; staging shares production's.
const BACKEND = ["local", "preview", "production"];

export const ENTRIES = [
	{
		key: "convexUrl",
		infisicalKey: "convex-url",
		description: "Convex client URL",
		secret: false,
		lands: {
			"vite-build": {
				name: "VITE_CONVEX_URL",
				environments: WEB,
				suppliedIn: { preview: "convex deploy", production: "convex deploy" },
			},
			"expo-build": {
				name: "EXPO_PUBLIC_CONVEX_URL",
				environments: APP_BUILD,
			},
			"expo-local": { name: "EXPO_PUBLIC_CONVEX_URL", environments: ["local"] },
		},
	},
	{
		key: "convexDeployment",
		infisicalKey: "convex-deployment",
		description:
			"Which Convex deployment the local CLI talks to. Written by `convex dev`.",
		secret: false,
		lands: {
			"local-tooling": { name: "CONVEX_DEPLOYMENT", environments: ["local"] },
		},
	},
	{
		key: "convexDeployKey",
		infisicalKey: "convex-deploy-key",
		description:
			"Deploy key scoping every `convex` command in CI: dev: in Infisical dev (the shared dev push, convex-dev.yml), preview kind in staging, prod: in prod. Absent from staging by design: a merge to main changes the production backend only through the production job. Never in local: a deploy key in .env.local blocks the local Convex guard.",
		secret: true,
		lands: {
			workflow: {
				name: "CONVEX_DEPLOY_KEY",
				environments: ["dev", "preview", "production"],
			},
		},
	},
	{
		key: "clerkPublishableKey",
		infisicalKey: "clerk-publishable-key",
		description:
			"Shared AppElent Clerk: pk_test_ in Infisical dev and staging, pk_live_ in prod",
		secret: false,
		lands: {
			"vite-build": { name: "VITE_CLERK_PUBLISHABLE_KEY", environments: WEB },
			"expo-build": {
				name: "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY",
				environments: APP_BUILD,
			},
			"expo-local": {
				name: "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY",
				environments: ["local"],
			},
		},
	},
	{
		key: "clerkJwtIssuerDomain",
		infisicalKey: "clerk-jwt-issuer-domain",
		description: "Issuer Convex trusts",
		secret: false,
		lands: {
			"convex-functions": {
				name: "CLERK_JWT_ISSUER_DOMAIN",
				environments: BACKEND,
			},
		},
	},
	{
		key: "helmAllowedUserIds",
		infisicalKey: "helm-allowed-user-ids",
		description:
			"Invite list: comma-separated Clerk user ids that may use Helm. Everyone else gets notAllowed.",
		secret: false,
		lands: {
			"convex-functions": {
				name: "HELM_ALLOWED_USER_IDS",
				environments: BACKEND,
			},
		},
	},
	{
		key: "helmCleanupOperator",
		infisicalKey: "helm-cleanup-operator",
		description:
			"Optional <callback connection id>:<OAuth client id> allowed to retire obsolete agent requests on this callback. Set to none to disable.",
		optional: true,
		secret: false,
		lands: {
			"convex-functions": {
				name: "HELM_CLEANUP_OPERATOR",
				environments: BACKEND,
			},
		},
	},
	{
		key: "mcpResourceUrls",
		infisicalKey: "mcp-resource-urls",
		description:
			"Comma-separated MCP endpoint URLs (<origin>/mcp) whose Clerk OAuth tokens Convex accepts; `none` where no MCP endpoint is served",
		secret: false,
		lands: {
			"convex-functions": { name: "MCP_RESOURCE_URLS", environments: BACKEND },
		},
	},
	{
		key: "linearOauthClientId",
		infisicalKey: "linear-client-id",
		description:
			"Helm's Linear OAuth app: client id, for the issues connection flow (/connections/linear/callback)",
		secret: false,
		lands: {
			"convex-functions": {
				name: "LINEAR_OAUTH_CLIENT_ID",
				environments: BACKEND,
			},
		},
	},
	{
		key: "linearOauthClientSecret",
		infisicalKey: "linear-client-secret",
		description: "Helm's Linear OAuth app: client secret",
		secret: true,
		lands: {
			"convex-functions": {
				name: "LINEAR_OAUTH_CLIENT_SECRET",
				environments: BACKEND,
			},
		},
	},
	{
		key: "githubOauthClientId",
		infisicalKey: "github-client-id",
		description:
			"Helm's GitHub OAuth app: client id, for the issues and code connections (/connections/github/callback)",
		secret: false,
		lands: {
			"convex-functions": {
				name: "GITHUB_OAUTH_CLIENT_ID",
				environments: BACKEND,
			},
		},
	},
	{
		key: "githubOauthClientSecret",
		infisicalKey: "github-client-secret",
		description: "Helm's GitHub OAuth app: client secret",
		secret: true,
		lands: {
			"convex-functions": {
				name: "GITHUB_OAUTH_CLIENT_SECRET",
				environments: BACKEND,
			},
		},
	},
	{
		key: "helmEncryptionKey",
		infisicalKey: "helm-encryption-key",
		description:
			"32 random bytes, base64: encrypts connection secrets and callback URLs at rest (AES-GCM, key version 1)",
		secret: true,
		lands: {
			"convex-functions": {
				name: "HELM_ENCRYPTION_KEY",
				environments: BACKEND,
			},
		},
	},
	{
		key: "sentryDsn",
		infisicalKey: "sentry-dsn",
		description:
			"DSN of the `helm` Sentry project. Public by design: it only accepts events. `convex/jobFailures.ts` posts failed crons and scheduled jobs to it; without it nothing is sent.",
		secret: false,
		lands: {
			"convex-functions": { name: "SENTRY_DSN", environments: ["production"] },
		},
	},
	{
		key: "sentryAuthToken",
		infisicalKey: "sentry-auth-token",
		description:
			"Build-only Sentry token for source-map and debug-symbol uploads to the `helm` project (vite.config.ts, the @sentry/react-native build step, the OTA publish wrapper). Never public; check-only builds run without it.",
		optional: true,
		secret: true,
		lands: {
			"local-tooling": { name: "SENTRY_AUTH_TOKEN", environments: ["local"] },
			// preview: repository scope (PREVIEW_SENTRY_AUTH_TOKEN), for the CI OTA.
			workflow: {
				name: "SENTRY_AUTH_TOKEN",
				environments: ["preview", ...APP],
			},
			"eas-tooling": { name: "SENTRY_AUTH_TOKEN", environments: APP },
		},
	},
	{
		key: "expoToken",
		infisicalKey: "expo-token",
		description:
			"Expo access token for the CI OTA publish to `preview` (mobile-update.yml) and its fingerprint check",
		optional: true,
		secret: true,
		lands: {
			workflow: { name: "EXPO_TOKEN", environments: ["preview"] },
		},
	},
	{
		key: "testUserEmail",
		infisicalKey: "test-user-email",
		description: "+clerk_test address on the development instance",
		optional: true,
		secret: false,
		lands: {
			"vite-build": { name: "VITE_TEST_USER_EMAIL", environments: ["local"] },
		},
	},
	{
		key: "testUserLinearTeam",
		infisicalKey: "helm-test-user-linear-team",
		description:
			"`<clerk user id>:<linear team id>`: keeps the dev test identity inside its Linear test team (convex/lib/confine.ts). Set it before Linear is connected for that identity. A missing or malformed team id refuses that user every Linear call; a value that is not a pair refuses everyone. Local and dev only (local lands on the shared dev deployment).",
		optional: true,
		secret: false,
		lands: {
			"convex-functions": {
				name: "HELM_TEST_USER_LINEAR_TEAM",
				environments: ["local"],
			},
		},
	},
	{
		key: "cloudflareApiToken",
		infisicalKey: "cloudflare-account-token",
		description: "Worker deploy token",
		secret: true,
		lands: {
			workflow: { name: "CLOUDFLARE_API_TOKEN", environments: WEB_DEPLOYED },
		},
	},
	{
		key: "cloudflareAccountId",
		infisicalKey: "cloudflare-account-id",
		description: "Cloudflare account for Worker deploys",
		secret: false,
		lands: {
			workflow: { name: "CLOUDFLARE_ACCOUNT_ID", environments: WEB_DEPLOYED },
		},
	},
	{
		key: "fixtureRequired",
		infisicalKey: "fixture-required",
		description: "Fixture, never merged",
		secret: false,
		lands: {
			"vite-build": { name: "VITE_FIXTURE_REQUIRED", environments: ["local"] },
		},
	},
] satisfies EnvironmentEntry[];

throw new Error("fixture: unreadable");
