import { isAllowed } from "@helm/core/access";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { appError } from "./errors";

type Ctx = QueryCtx | MutationCtx;

/** The signed-in Clerk user id, or the keyed `signInRequired` error. */
export async function requireUserId(ctx: Ctx): Promise<string> {
	const identity = await ctx.auth.getUserIdentity();
	if (!identity) throw appError("signInRequired");
	return identity.subject;
}

/**
 * Whether a signed-in Clerk user may use Helm. Sign-up is invite-only: the
 * shared AppElent Clerk instance serves every app, so Helm admits only the
 * user ids in `HELM_ALLOWED_USER_IDS`. An unset variable admits nobody.
 */
export function isAllowedUser(userId: string): boolean {
	return isAllowed(process.env.HELM_ALLOWED_USER_IDS, userId);
}

/**
 * The caller's user id, for every function that reads or writes Helm data.
 * Refuses a signed-out caller (`signInRequired`) and a signed-in caller who is
 * not on the allowlist (`notAllowed`). Every row a function touches is then
 * scoped to this id.
 */
export async function requireAllowedUserId(ctx: Ctx): Promise<string> {
	const userId = await requireUserId(ctx);
	if (!isAllowedUser(userId)) throw appError("notAllowed");
	return userId;
}
