/// <reference types="vite/client" />

interface ImportMetaEnv {
	readonly VITE_CLERK_PUBLISHABLE_KEY?: string;
	readonly VITE_CONVEX_URL?: string;
	/** Stamped by vite.config.ts: `production`, `staging`, `preview` or `ci`. */
	readonly VITE_SENTRY_ENVIRONMENT?: string;
	/** Stamped by vite.config.ts: `helm@<version>+<short sha>`. */
	readonly VITE_SENTRY_RELEASE?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
