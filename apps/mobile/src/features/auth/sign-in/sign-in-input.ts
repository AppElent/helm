/** Clerk's email code is six digits. */
export const CODE_LENGTH = 6;

/** A loose shape check; Clerk is the judge of whether the address exists. */
export function isPlausibleEmail(value: string): boolean {
	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** Keeps the digits a person typed or pasted, up to the code's length. */
export function normalizeCode(value: string): string {
	return value.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

/** The second steps the app can finish: each is a six-digit code. */
export const SECOND_FACTORS = ["totp", "phone_code", "email_code"] as const;
export type SecondFactor = (typeof SECOND_FACTORS)[number];

/**
 * The second step to ask for, from the strategies Clerk offers for this
 * account: an authenticator app first, then a text, then an email code.
 * `null` when only steps the app cannot do are left (such as backup codes).
 */
export function pickSecondFactor(
	offered: readonly { strategy: string }[],
): SecondFactor | null {
	const strategies = new Set(offered.map((factor) => factor.strategy));
	return SECOND_FACTORS.find((strategy) => strategies.has(strategy)) ?? null;
}

/** Clerk's default minimum, matching the instance's empty `min_length`. */
export const PASSWORD_MIN_LENGTH = 8;

/** iOS `passwordRules`, so a generated password passes Clerk. */
export const PASSWORD_RULES = `minlength: ${PASSWORD_MIN_LENGTH};`;

/** The codes in a Clerk API error (`errors[].code`), or none. */
export function clerkErrorCodes(error: unknown): string[] {
	const errors = (error as { errors?: unknown } | null)?.errors;
	if (!Array.isArray(errors)) return [];
	return errors.flatMap((item) => {
		const code = (item as { code?: unknown } | null)?.code;
		return typeof code === "string" ? [code] : [];
	});
}

/**
 * Whether a failed sign-in means the email has no AppElent account yet, so
 * the app offers to create one (APP-2172).
 */
export function isUnknownAccount(error: unknown): boolean {
	return clerkErrorCodes(error).includes("form_identifier_not_found");
}

/** What to tell the reader when Clerk refuses a new account's password. */
export type SignUpErrorKey =
	| "passwordTooShort"
	| "passwordPwned"
	| "signUpFailed";

export function signUpErrorKey(error: unknown): SignUpErrorKey {
	const codes = clerkErrorCodes(error);
	if (codes.includes("form_password_pwned")) return "passwordPwned";
	if (
		codes.includes("form_password_length_too_short") ||
		codes.includes("form_password_validation_failed")
	) {
		return "passwordTooShort";
	}
	return "signUpFailed";
}
