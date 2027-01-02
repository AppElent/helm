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
		if (typeof identity.client_id !== "string" || !identity.client_id.trim())
			throw appError("connectedAppNoAccess");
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

/**
 * The caller, for every function that reads or writes Helm data. Refuses a
 * signed-out caller (`signInRequired`) and a connected app outside its
 * scopes. Every signed-in AppElent account has its own Helm (APP-1946), so
 * there is no invite list: every row a function touches is scoped to
 * `caller.userId`, and that scoping is what keeps users apart.
 */
export async function requireCaller(ctx: Ctx): Promise<Caller> {
	const caller = await resolveCaller(ctx);
	if (!caller) throw appError("signInRequired");
	return caller;
}

/** The caller's Clerk user id; see `requireCaller`. */
export async function requireUserId(ctx: Ctx): Promise<string> {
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

/** Parses TEST_DATA_EMAILS into lowercase entries; blanks are dropped. */
export function parseTestDataEmails(value: string | undefined): string[] {
	return (value ?? "")
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.filter((entry) => entry.length > 0);
}

/** Whether `email` is on the list. A missing or blank email never matches. */
export function isTestDataEmail(
	email: string | undefined,
	list: string | undefined,
): boolean {
	const normalized = email?.trim().toLowerCase();
	if (!normalized) return false;
	return parseTestDataEmails(list).includes(normalized);
}

/**
 * The test-data gate (docs/standards/test-data.md, APP-2270): true only for
 * the Helm app itself (never a connected app) signed in with a verified
 * `email` on TEST_DATA_EMAILS. Anything else is false: signed out, no email,
 * an unverified one, or an unset, empty or comma-only list. Call it in
 * `testData.availability` and again in every mutation that loads or clears.
 */
export async function testDataAllowed(
	ctx: Ctx,
	list: string | undefined = process.env.TEST_DATA_EMAILS,
): Promise<boolean> {
	const identity = await ctx.auth.getUserIdentity();
	if (!identity || identity.emailVerified !== true) return false;
	if (connectedAppScopes(identity)) return false;
	return isTestDataEmail(identity.email, list);
}
