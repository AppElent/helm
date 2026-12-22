// Static dot access: Metro inlines EXPO_PUBLIC_* at build time.
const convexUrl = process.env.EXPO_PUBLIC_CONVEX_URL;
const clerkKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

/**
 * The backend config every build needs: the app always runs on Convex behind
 * Clerk. The typed fake (fake-helm-data.ts) is for tests, and for dev-build
 * screenshots through `EXPO_PUBLIC_HELM_DEMO` (demo-mode.ts). Without config
 * the app fails loudly at startup.
 */
export function requireConfig(): { convexUrl: string; clerkKey: string } {
	if (!convexUrl || !clerkKey) {
		throw new Error(
			"EXPO_PUBLIC_CONVEX_URL and EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY are not set; apply the local env files (docs/standards/environments.md).",
		);
	}
	return { convexUrl, clerkKey };
}
