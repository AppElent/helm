/**
 * Every environment variable Helm reads, and who reads it. Values live in
 * Infisical (`/` shared, `/helm` overrides); routing is the shared model in
 * docs/standards/environments.md.
 *
 * Convex: dev `patient-shrimp-973`, production `laudable-seal-93` (EU Ireland,
 * empty until the first production deploy).
 *
 * Exception (APP-1064, Head of Engineering): for v1, staging
 * (helm-stg.appelent.nl) runs on the dev deployment and reads Infisical `dev`,
 * so its Clerk keys, Convex URL and backend values match the deployment it
 * talks to. The standard (staging is a frontend on production Convex, from
 * Infisical `prod`) returns with its own card once production goes live.
 */
import type { EnvironmentEntry } from "./scripts/lib/env/types.ts";

export const ENV_CONFIG = {
	appName: "helm",
	source: { paths: ["/", "/helm"], environments: { staging: "dev" } },
	convex: {
		project: "eric-jansen:helm",
		deployments: {
			dev: "patient-shrimp-973",
			staging: "patient-shrimp-973",
			production: "laudable-seal-93",
		},
	},
	worker: { name: "helm" },
	mobile: { path: "apps/mobile" },
	github: { repository: "AppElent/helm" },
} as const;

export const ENVIRONMENTS = [
	"local",
	"preview",
	"staging",
	"production",
] as const;

const WEB = ["local", "preview", "staging", "production"];
const WEB_DEPLOYED = ["preview", "staging", "production"];
const APP = ["staging", "production"];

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
			"expo-build": { name: "EXPO_PUBLIC_CONVEX_URL", environments: APP },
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
			"Deploy key: preview kind in Infisical staging, production kind in prod",
		secret: true,
		lands: {
			workflow: {
				name: "CONVEX_DEPLOY_KEY",
				environments: ["preview", "production"],
			},
		},
	},
	{
		key: "convexStagingDeployKey",
		infisicalKey: "convex-staging-deploy-key",
		description:
			"Deploy key for the dev deployment patient-shrimp-973 (`dev:` kind), in Infisical dev: staging deploys its functions there (APP-1064). Until it exists, the staging deploy ships only the Worker and warns.",
		optional: true,
		secret: true,
		lands: {
			workflow: { name: "CONVEX_DEPLOY_KEY", environments: ["staging"] },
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
				environments: APP,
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
				environments: WEB,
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
			"convex-functions": { name: "HELM_ALLOWED_USER_IDS", environments: WEB },
		},
	},
	{
		key: "mcpResourceUrls",
		infisicalKey: "mcp-resource-urls",
		description:
			"Comma-separated MCP endpoint URLs (<origin>/mcp) whose Clerk OAuth tokens Convex accepts; `none` where no MCP endpoint is served",
		secret: false,
		lands: {
			"convex-functions": { name: "MCP_RESOURCE_URLS", environments: WEB },
		},
	},
	{
		key: "linearOauthClientId",
		infisicalKey: "linear-client-id",
		description:
			"Helm's Linear OAuth app: client id, for the issues connection flow (/connections/linear/callback)",
		secret: false,
		lands: {
			"convex-functions": { name: "LINEAR_OAUTH_CLIENT_ID", environments: WEB },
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
				environments: WEB,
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
			"convex-functions": { name: "GITHUB_OAUTH_CLIENT_ID", environments: WEB },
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
				environments: WEB,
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
			"convex-functions": { name: "HELM_ENCRYPTION_KEY", environments: WEB },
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
] satisfies EnvironmentEntry[];
