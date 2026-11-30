/**
 * The two public values the web build needs (env.manifest.ts routes them).
 * Read once here so a missing value fails loudly at startup.
 */
function required(name: string, value: string | undefined): string {
	if (!value)
		throw new Error(
			`${name} is not set. Run pnpm env:apply local --only file.`,
		);
	return value;
}

export const clerkPublishableKey = required(
	"VITE_CLERK_PUBLISHABLE_KEY",
	import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
export const convexUrl = required(
	"VITE_CONVEX_URL",
	import.meta.env.VITE_CONVEX_URL,
);
