// @vitest-environment node
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import {
	clerkIssuerFromPublishableKey,
	createClerkTokenVerifier,
	parseBearerToken,
} from "./auth";

const ISSUER = "https://clerk.example";
const RESOURCE = "https://helm.example/mcp";

async function keys() {
	const { publicKey, privateKey } = await generateKeyPair("RS256");
	const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
	return { privateKey, jwks: createLocalJWKSet({ keys: [jwk] }) };
}

async function token(
	privateKey: CryptoKey,
	claims: Record<string, unknown>,
	{
		audience = RESOURCE,
		issuer = ISSUER,
		expiresIn = "5m",
	}: { audience?: string; issuer?: string; expiresIn?: string } = {},
) {
	return await new SignJWT(claims)
		.setProtectedHeader({ alg: "RS256", kid: "k1" })
		.setIssuer(issuer)
		.setAudience(audience)
		.setSubject("user_eric")
		.setIssuedAt()
		.setExpirationTime(expiresIn)
		.sign(privateKey);
}

describe("Clerk token verifier", () => {
	it("accepts an OAuth token for this resource with its scopes", async () => {
		const { privateKey, jwks } = await keys();
		const verify = createClerkTokenVerifier(ISSUER, jwks);
		const access = await verify(
			await token(privateKey, {
				client_id: "client_t3",
				scope: "helm:read helm:write",
			}),
			RESOURCE,
		);
		expect(access).toMatchObject({
			userId: "user_eric",
			clientId: "client_t3",
		});
		expect([...(access?.scopes ?? [])].sort()).toEqual([
			"helm:read",
			"helm:write",
		]);
	});

	it("refuses another audience, another issuer, an expired token and a session token", async () => {
		const { privateKey, jwks } = await keys();
		const verify = createClerkTokenVerifier(ISSUER, jwks);
		const claims = { client_id: "client_t3", scope: "helm:read" };
		expect(
			await verify(
				await token(privateKey, claims, {
					audience: "https://other.example/mcp",
				}),
				RESOURCE,
			),
		).toBeUndefined();
		expect(
			await verify(
				await token(privateKey, claims, { issuer: "https://evil.example" }),
				RESOURCE,
			),
		).toBeUndefined();
		expect(
			await verify(
				await token(privateKey, claims, { expiresIn: "-1m" }),
				RESOURCE,
			),
		).toBeUndefined();
		// The app's own session token carries no client_id.
		expect(
			await verify(await token(privateKey, { scope: "helm:read" }), RESOURCE),
		).toBeUndefined();
	});

	it("refuses a token signed by another key", async () => {
		const { jwks } = await keys();
		const other = await keys();
		const verify = createClerkTokenVerifier(ISSUER, jwks);
		expect(
			await verify(
				await token(other.privateKey, { client_id: "c", scope: "helm:read" }),
				RESOURCE,
			),
		).toBeUndefined();
	});
});

describe("auth helpers", () => {
	it("reads a bearer token and a Clerk issuer", () => {
		expect(parseBearerToken("Bearer abc")).toBe("abc");
		expect(parseBearerToken("Basic abc")).toBeUndefined();
		expect(parseBearerToken("Bearer a b")).toBeUndefined();
		expect(
			clerkIssuerFromPublishableKey(`pk_test_${btoa("clerk.example$")}`),
		).toBe("https://clerk.example");
	});
});
