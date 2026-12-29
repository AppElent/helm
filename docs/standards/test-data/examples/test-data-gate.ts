// Test-data gate (docs/standards/test-data.md). Add to convex/lib/auth.ts, the
// one module that reads ctx.auth (docs/standards/convex.md).
//
// Contract: testDataAllowed(ctx) is true only when the caller's identity has an
// `email` claim that equals one entry of TEST_DATA_EMAILS (a comma-separated
// list, each entry trimmed, compared case-insensitively) and an `emailVerified`
// claim that is `true`. Anything else is false: no identity, no email, no or a
// false verification claim, an unset, empty or comma-only list. Call it in
// `testData.availability`, and again in every mutation that loads or clears
// test data.
import type { Auth } from "convex/server";

/** Parses TEST_DATA_EMAILS into lowercase entries; blanks are dropped. */
export function parseTestDataEmails(value: string | undefined): string[] {
	return (value ?? "")
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.filter((entry) => entry.length > 0);
}

/** Whether `email` is on the list. A missing or blank email never matches. */
export function isTestDataEmail(email: string | undefined, list: string | undefined): boolean {
	const normalized = email?.trim().toLowerCase();
	if (!normalized) return false;
	return parseTestDataEmails(list).includes(normalized);
}

/** The server-side gate. `list` defaults to the deployment's TEST_DATA_EMAILS. */
export async function testDataAllowed(
	ctx: { auth: Auth },
	list: string | undefined = process.env.TEST_DATA_EMAILS,
): Promise<boolean> {
	const identity = await ctx.auth.getUserIdentity();
	if (!identity || identity.emailVerified !== true) return false;
	return isTestDataEmail(identity.email, list);
}
