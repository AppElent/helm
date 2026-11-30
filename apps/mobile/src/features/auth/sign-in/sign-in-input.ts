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
