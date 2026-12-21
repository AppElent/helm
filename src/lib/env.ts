/**
 * The two public values the web build needs (env.manifest.ts routes them).
 * Read when the auth providers mount, so a missing value fails loudly there,
 * and the Playwright build (`--mode e2e`, which never mounts them) runs
 * without them.
 */
function required(name: string, value: string | undefined): string {
	if (!value)
		throw new Error(`${name} is not set. Apply the local env files first.`);
	return value;
}

export function clerkPublishableKey(): string {
	return required(
		"VITE_CLERK_PUBLISHABLE_KEY",
		import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
	);
}

export function convexUrl(): string {
	return required("VITE_CONVEX_URL", import.meta.env.VITE_CONVEX_URL);
}

/**
 * The Playwright smoke build (`vite dev --mode e2e`): no Clerk or Convex, a
 * stub session and the demo data. Only the dev server can enter it: a built
 * bundle has `DEV` false, so the stub is compiled out of every deployable
 * build, whatever its mode (vite.config.ts also refuses `build --mode e2e`).
 */
export function e2eEnabled(env: { DEV: boolean; MODE: string }): boolean {
	return env.DEV && env.MODE === "e2e";
}

export const isE2E = e2eEnabled(import.meta.env);
