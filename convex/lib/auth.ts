import { isAllowed } from "@helm/core/access";
import { RECENT_SIGN_IN_MS } from "@helm/core/model";
import type { Auth, UserIdentity } from "convex/server";
import { appError } from "./errors";

/** The OAuth scopes Helm's MCP endpoint understands, created in Clerk. */
export const MCP_READ_SCOPE = "helm:read";
export const MCP_WRITE_SCOPE = "helm:write";

/** Any function context: Convex hands every one an `auth`. */
type Ctx = { auth: Auth };

/** Whether this context can write: mutations and actions can, queries cannot. */
function canWriteContext(ctx: Ctx): boolean {
	return "runMutation" in ctx || "scheduler" in ctx;
}

/**
 * The scopes of a Clerk OAuth token (a connected app such as an agent's MCP
 * client), or null for the app's own session token. OAuth access tokens carry
 * `client_id`; the app's `convex` template does not.
 */
export function connectedAppScopes(identity: UserIdentity): Set<string> | null {
	if (typeof identity.client_id !== "string") return null;
	const scopes = new Set<string>();
	if (typeof identity.scope === "string")
		for (const scope of identity.scope.split(" ")) if (scope) scopes.add(scope);
	if (Array.isArray(identity.scp))
		for (const scope of identity.scp)
			if (typeof scope === "string") scopes.add(scope);
	return scopes;
}

/** Who is calling, as every Helm function sees it. */
export type Caller = {
	userId: string;
	/** Set for a connected app (an agent through MCP), absent for the app. */
	clientId?: string;
	identity: UserIdentity;
};

/**
 * The one place that reads `ctx.auth` (docs/standards/convex.md). Resolves
 * the caller and applies the connected-app rule (docs/standards/mcp.md): a
 * connected app needs a Helm scope, and without `helm:write` it may only
 * read, so a mutation or an action refuses it.
 */
async function resolveCaller(ctx: Ctx): Promise<Caller | null> {
	const identity = await ctx.auth.getUserIdentity();
	if (!identity) return null;
	const scopes = connectedAppScopes(identity);
	if (scopes) {
		if (!scopes.has(MCP_READ_SCOPE) && !scopes.has(MCP_WRITE_SCOPE))
			throw appError("connectedAppNoAccess");
		if (canWriteContext(ctx) && !scopes.has(MCP_WRITE_SCOPE))
			throw appError("connectedAppReadOnly");
	}
	return {
		userId: identity.subject,
		clientId: scopes ? (identity.client_id as string) : undefined,
		identity,
	};
}

/** The signed-in Clerk user id, or the keyed `signInRequired` error. */
export async function requireUserId(ctx: Ctx): Promise<string> {
	const caller = await resolveCaller(ctx);
	if (!caller) throw appError("signInRequired");
	return caller.userId;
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
 * The caller, for every function that reads or writes Helm data. Refuses a
 * signed-out caller (`signInRequired`), a signed-in caller who is not on the
 * allowlist (`notAllowed`), and a connected app outside its scopes. Every row
 * a function touches is then scoped to `caller.userId`.
 */
export async function requireCaller(ctx: Ctx): Promise<Caller> {
	const caller = await resolveCaller(ctx);
	if (!caller) throw appError("signInRequired");
	if (!isAllowedUser(caller.userId)) throw appError("notAllowed");
	return caller;
}

/** The caller's user id; see `requireCaller`. */
export async function requireAllowedUserId(ctx: Ctx): Promise<string> {
	return (await requireCaller(ctx)).userId;
}

/**
 * The caller, for what stays in the Helm app: connections, routes, settings,
 * devices and answering kinds that need the full app. Connected apps are
 * refused whatever they were granted.
 */
export async function requireAppCaller(ctx: Ctx): Promise<Caller> {
	const caller = await requireCaller(ctx);
	if (caller.clientId) throw appError("connectedAppRefused");
	return caller;
}

/**
 * Whether the caller's session verified a factor in the last five minutes.
 * Clerk puts the factor ages in minutes in `fva` ([first, second], -1 for
 * never).
 *
 * Convex drops `fva` from the identity (it changes every minute and would
 * bust the query cache), so on a real deployment this is always false: it
 * fails closed. Until a Clerk reverification step lands, merge and release
 * answers need a Face ID device signature. See the PR's open points.
 */
export function signedInRecently(caller: Caller): boolean {
	const fva = caller.identity.fva;
	if (!Array.isArray(fva)) return false;
	const limit = RECENT_SIGN_IN_MS / 60_000;
	return fva.some(
		(minutes) =>
			typeof minutes === "number" && minutes >= 0 && minutes <= limit,
	);
}
