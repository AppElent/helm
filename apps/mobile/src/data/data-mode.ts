// Static dot access: Metro inlines EXPO_PUBLIC_* at build time.
const convexUrl = process.env.EXPO_PUBLIC_CONVEX_URL;
const clerkKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

/**
 * A development build without backend config runs on the typed fake
 * (fake-helm-data.ts): no Clerk, no Convex, sample items. It exists for the
 * simulator while APP-1048 builds the Convex functions. A release build never
 * takes this path; without config it fails loudly at startup instead.
 */
export const SAMPLE_DATA = __DEV__ && (!convexUrl || !clerkKey);

export function requireConfig(): { convexUrl: string; clerkKey: string } {
	if (!convexUrl || !clerkKey) {
		throw new Error(
			"EXPO_PUBLIC_CONVEX_URL and EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY are not set; apply the local env files (docs/standards/environments.md).",
		);
	}
	return { convexUrl, clerkKey };
}
