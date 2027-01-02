import type { Messages } from "./messages.ts";

/** A failure the user should see: the key of its text in the catalog. */
export type ServerErrorCode = keyof Messages["serverErrors"];

/** Every code, so a missing one fails typecheck (`satisfies` both ways). */
const CODE_LIST = {
	signInRequired: true,
	profileMissing: true,
	connectedAppNoAccess: true,
	connectedAppReadOnly: true,
	connectedAppRefused: true,
	notFound: true,
	invalidInput: true,
	dedupeKeyConflict: true,
	itemClosed: true,
	itemNotAnswered: true,
	invalidOption: true,
	headMoved: true,
	openInHelm: true,
	delegateNotAllowed: true,
	delegateOwnItem: true,
	reverseClosed: true,
	recentSignInRequired: true,
	deviceSignatureInvalid: true,
	deviceUnknown: true,
	callbackInvalid: true,
	connectionInUse: true,
	actionUnavailable: true,
	nameTaken: true,
	answerNotDone: true,
	encryptionUnavailable: true,
	t3NotConnected: true,
	itemChanged: true,
	mergeOptionInvalid: true,
	providerUnreachable: true,
	providerRateLimited: true,
	providerRevoked: true,
	setupNotAllowed: true,
	setupStale: true,
	promptNotAllowed: true,
	noteRequired: true,
	accountChanged: true,
	accountDeleted: true,
	openItemsLimit: true,
	postRateLimit: true,
	sourcesLimit: true,
	sourcesTotalLimit: true,
	callbacksLimit: true,
	cleanupAgentsLimit: true,
	routesLimit: true,
	rulesLimit: true,
	reopenLimit: true,
	notesLimit: true,
	noteDone: true,
	testDataUnavailable: true,
} satisfies Record<ServerErrorCode, true>;

const CODES = new Set<string>(Object.keys(CODE_LIST));

export function isServerErrorCode(value: unknown): value is ServerErrorCode {
	return typeof value === "string" && CODES.has(value);
}

/** The server code a caught error carries (a `ConvexError`), if it is a known one. */
export function serverErrorCode(caught: unknown): ServerErrorCode | undefined {
	const data =
		typeof caught === "object" && caught !== null && "data" in caught
			? (caught as { data: unknown }).data
			: undefined;
	const code =
		typeof data === "object" && data !== null && "code" in data
			? (data as { code: unknown }).code
			: undefined;
	return isServerErrorCode(code) ? code : undefined;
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
	const code = serverErrorCode(caught);
	return code ? messages.serverErrors[code] : fallback;
}
