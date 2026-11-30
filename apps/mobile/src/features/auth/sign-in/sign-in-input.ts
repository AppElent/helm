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
