import { RECENT_SIGN_IN_MS } from "@helm/core/model";
import {
	createRemoteJWKSet,
	type JWTPayload,
	type JWTVerifyGetKey,
	jwtVerify,
} from "jose";
import { appError } from "./errors";

/**
 * Recent sign-in for merge and release answers on web (design choice 2).
 *
 * Clerk's session token carries `fva`: the minutes since the session last
 * verified its first and second factor ([first, second], -1 for never).
 * Convex leaves `fva` out of the identity, so the web app sends a fresh
 * session token after Clerk's reverification and an action checks it here:
 * signed by the same Clerk instance, for the same user, with a factor
 * verified in the last five minutes. Actions only (it fetches Clerk's JWKS).
 */

/** The audience the web app's session tokens carry (convex/auth.config.ts). */
const SESSION_AUDIENCE = "convex";

let remoteKeys: { issuer: string; keys: JWTVerifyGetKey } | undefined;

function clerkKeys(issuer: string): JWTVerifyGetKey {
	if (remoteKeys?.issuer !== issuer)
		remoteKeys = {
			issuer,
			keys: createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)),
		};
	return remoteKeys.keys;
}

/** Whether a verified session token shows a factor verified within five minutes. */
export function hasRecentFactor(payload: JWTPayload): boolean {
	const fva = payload.fva;
	if (!Array.isArray(fva)) return false;
	const limit = RECENT_SIGN_IN_MS / 60_000;
	return fva.some(
		(minutes) => typeof minutes === "number" && minutes >= 0 && minutes < limit,
	);
}

/**
 * Refuses with `recentSignInRequired` unless `token` is a valid Clerk
 * session token of `userId` with a recent factor. `keys` is a test seam.
 */
export async function requireRecentSignIn(
	token: string,
	userId: string,
	keys?: JWTVerifyGetKey,
): Promise<void> {
	const issuer = process.env.CLERK_JWT_ISSUER_DOMAIN?.replace(/\/$/, "");
	if (!issuer) throw appError("recentSignInRequired");
	let payload: JWTPayload;
	try {
		({ payload } = await jwtVerify(
			token.slice(0, 8192),
			keys ?? clerkKeys(issuer),
			{
				issuer,
				algorithms: ["RS256"],
				// Clerk session tokens live a minute; allow a little clock skew.
				clockTolerance: 5,
			},
		));
	} catch {
		throw appError("recentSignInRequired");
	}
	// A session token of this user, not an OAuth token: those carry a
	// `client_id`, no `sid`, and the MCP resource URL as audience. The
	// AppElent instance stamps session tokens with the `convex` audience.
	if (payload.sub !== userId || typeof payload.sid !== "string")
		throw appError("recentSignInRequired");
	if (payload.client_id !== undefined) throw appError("recentSignInRequired");
	if (payload.aud !== undefined && payload.aud !== SESSION_AUDIENCE)
		throw appError("recentSignInRequired");
	if (!hasRecentFactor(payload)) throw appError("recentSignInRequired");
}
