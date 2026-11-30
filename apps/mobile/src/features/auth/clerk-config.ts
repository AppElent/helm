// Static dot access: Metro inlines EXPO_PUBLIC_* at build time.
const key = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
if (!key) {
	throw new Error(
		"EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is not set. Run `pnpm env:apply local --only file`.",
	);
}

export const publishableKey: string = key;
