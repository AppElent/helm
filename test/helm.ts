import { convexTest } from "convex-test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { vi } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { modules } from "./convexModules";

const ISSUER = "https://clerk.test";

export const ERIC = { subject: "user_eric", issuer: ISSUER };
export const ANNA = { subject: "user_anna", issuer: ISSUER };
export const STRANGER = { subject: "user_stranger", issuer: ISSUER };

/** Eric's agent: a Clerk OAuth token with the given scopes. */
export function agent(
	scope: string,
	subject = "user_eric",
	clientId = "client_t3",
) {
	return { subject, issuer: ISSUER, client_id: clientId, scope };
}

/** Signs Clerk session tokens in tests; `OTHER_KEY` is not in the JWKS. */
const CLERK_KEY = await generateKeyPair("RS256", { extractable: true });
export const OTHER_KEY = await generateKeyPair("RS256");
const CLERK_JWKS = {
	keys: [
		{ ...(await exportJWK(CLERK_KEY.publicKey)), kid: "test", alg: "RS256" },
	],
};

/** Serves the test Clerk instance's JWKS to `lib/recentSignIn.ts`. */
export function stubClerkJwks() {
	process.env.CLERK_JWT_ISSUER_DOMAIN = ISSUER;
	const real = globalThis.fetch;
	vi.stubGlobal(
		"fetch",
		async (input: RequestInfo | URL, init?: RequestInit) =>
			String(input instanceof Request ? input.url : input) ===
			`${ISSUER}/.well-known/jwks.json`
				? Response.json(CLERK_JWKS)
				: real(input, init),
	);
}

/**
 * Eric's Clerk session token, as the web app sends it after reverification:
 * audience `convex`, signed in a minute ago unless `fva` says otherwise. Pass `undefined` to
 * leave a claim out.
 */
export async function sessionToken(
	claims: {
		sub?: string;
		sid?: string;
		fva?: number[];
		aud?: string;
		iss?: string;
		expiresIn?: number;
	},
	key: { privateKey: CryptoKey } = CLERK_KEY,
) {
	const all = {
		sub: "user_eric",
		sid: "sess_1",
		fva: [1, -1],
		aud: "convex",
		iss: ISSUER,
		...claims,
	};
	const now = Math.floor(Date.now() / 1000);
	const jwt = new SignJWT({
		...(all.sid !== undefined && { sid: all.sid }),
		...(all.fva !== undefined && { fva: all.fva }),
	})
		.setProtectedHeader({ alg: "RS256", kid: "test" })
		.setSubject(all.sub)
		.setIssuer(all.iss)
		.setIssuedAt(now - 1)
		.setExpirationTime(now + (claims.expiresIn ?? 60));
	if (all.aud) jwt.setAudience(all.aud);
	return await jwt.sign(key.privateKey);
}

/** 32 zero-free test bytes, base64. */
export const TEST_ENCRYPTION_KEY = btoa(
	String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i + 1)),
);

export function setupEnv() {
	process.env.HELM_ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
}

export function clearEnv() {
	delete process.env.HELM_ENCRYPTION_KEY;
	delete process.env.CLERK_JWT_ISSUER_DOMAIN;
}

/** `transactionLimits`: enforce Convex's per-transaction read limits. */
export function setup(transactionLimits = false) {
	return transactionLimits
		? convexTest({ schema, modules, transactionLimits })
		: convexTest(schema, modules);
}

export type T = ReturnType<typeof setup>;

/** A decision item as an agent posts it. */
export function decision(overrides: Record<string, unknown> = {}) {
	return {
		dedupeKey: "app-1:choice",
		kind: "choice" as const,
		title: "Pick a name",
		why: "Only you decide names.",
		question: "Which name?",
		options: [{ label: "Helm", consequence: "Keep it" }, { label: "Rudder" }],
		recommended: 0,
		app: "Helm",
		...overrides,
	};
}

export async function postAs(
	t: T,
	identity: Parameters<T["withIdentity"]>[0],
	overrides: Record<string, unknown> = {},
) {
	return await t
		.withIdentity(identity)
		.action(api.items.post, decision(overrides) as never);
}
