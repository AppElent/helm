import { RECENT_SIGN_IN_MINUTES } from "@helm/core/inbox";

/**
 * Confirms it's you before deleting Helm data on iOS (APP-1970), the way the
 * web's reverification does: a sign-in in the last five minutes passes, and
 * an older one gets a code by email instead of being signed out. Every Helm
 * account has a verified email address (email code, Apple and Microsoft all
 * give one), so the code works for each way of signing in.
 */

type Verification = {
	status: "needs_first_factor" | "needs_second_factor" | "complete";
	supportedFirstFactors?:
		| { strategy: string; emailAddressId?: string; safeIdentifier?: string }[]
		| null;
};

/** The part of Clerk's signed-in session this uses. */
export type VerifyingSession = {
	reload(): Promise<{ factorVerificationAge: [number, number] | null }>;
	startVerification(params: { level: "first_factor" }): Promise<Verification>;
	prepareFirstFactorVerification(params: {
		strategy: "email_code";
		emailAddressId: string;
	}): Promise<Verification>;
	attemptFirstFactorVerification(params: {
		strategy: "email_code";
		code: string;
	}): Promise<Verification>;
};

/** Asks for the emailed code; `null` when cancelled. */
export type AskCode = (prompt: {
	email: string;
	wrong: boolean;
}) => Promise<string | null>;

export type Identity = "confirmed" | "cancelled" | "unavailable";

/** Wrong codes before it gives up; Clerk limits attempts too. */
const MAX_ATTEMPTS = 3;

/** Whether Clerk's first-factor age (minutes, -1 for never) is recent. */
export function isRecentFactorAge(age: number | undefined): boolean {
	return age !== undefined && age >= 0 && age < RECENT_SIGN_IN_MINUTES;
}

function isWrongCode(error: unknown): boolean {
	const errors = (error as { errors?: { code?: string }[] } | null)?.errors;
	return (
		Array.isArray(errors) &&
		errors.some((item) => item.code === "form_code_incorrect")
	);
}

/**
 * `confirmed` once Clerk counts a recent first factor, `cancelled` when the
 * code prompt is dismissed, `unavailable` when there is no email code to
 * send (or Clerk wants more). A Clerk failure other than a wrong code throws.
 */
export async function confirmIdentity(
	session: VerifyingSession,
	askCode: AskCode,
): Promise<Identity> {
	// The cached factor age can be minutes old: read it fresh.
	const fresh = await session.reload();
	if (isRecentFactorAge(fresh.factorVerificationAge?.[0])) return "confirmed";
	const started = await session.startVerification({ level: "first_factor" });
	if (started.status === "complete") return "confirmed";
	const factor = started.supportedFirstFactors?.find(
		(item) => item.strategy === "email_code" && item.emailAddressId,
	);
	if (started.status !== "needs_first_factor" || !factor?.emailAddressId)
		return "unavailable";
	await session.prepareFirstFactorVerification({
		strategy: "email_code",
		emailAddressId: factor.emailAddressId,
	});
	let wrong = false;
	for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
		const code = (
			await askCode({ email: factor.safeIdentifier ?? "", wrong })
		)?.trim();
		if (!code) return "cancelled";
		try {
			const result = await session.attemptFirstFactorVerification({
				strategy: "email_code",
				code,
			});
			return result.status === "complete" ? "confirmed" : "unavailable";
		} catch (error) {
			if (!isWrongCode(error)) throw error;
			wrong = true;
		}
	}
	return "unavailable";
}
