import type { Messages } from "./messages.ts";

/** A failure the user should see: the key of its text in the catalog. */
export type ServerErrorCode = keyof Messages["serverErrors"];

const CODES = new Set<string>([
	"signInRequired",
	"notAllowed",
	"profileMissing",
] satisfies ServerErrorCode[]);

export function isServerErrorCode(value: unknown): value is ServerErrorCode {
	return typeof value === "string" && CODES.has(value);
}

/**
 * The text for a caught error: a known server code shows its message, anything
 * else (network failure, crash) shows the fallback, so raw server text never
 * reaches the UI. Works on a `ConvexError` without importing Convex.
 */
export function errorMessage(
	messages: Messages,
	caught: unknown,
	fallback: string,
): string {
	const data =
		typeof caught === "object" && caught !== null && "data" in caught
			? (caught as { data: unknown }).data
			: undefined;
	const code =
		typeof data === "object" && data !== null && "code" in data
			? (data as { code: unknown }).code
			: undefined;
	return isServerErrorCode(code) ? messages.serverErrors[code] : fallback;
}
