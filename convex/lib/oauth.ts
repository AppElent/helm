/**
 * OAuth for the issues and code connections (Linear, GitHub). Helm's own
 * OAuth apps; client ids and secrets live in the Convex env
 * (`LINEAR_OAUTH_CLIENT_ID`, `LINEAR_OAUTH_CLIENT_SECRET`,
 * `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`). Actions only.
 */

import { fromBase64, toBase64 } from "./crypto";
import { appError } from "./errors";

export const OAUTH_PROVIDERS = ["linear", "github"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

/** The web origins a callback may return to (fixed with the OAuth apps). */
export const OAUTH_ORIGINS = [
	"http://localhost:3000",
	"https://helm-stg.appelent.nl",
	"https://helm.appelent.nl",
] as const;

export function redirectUriAllowed(
	provider: OAuthProvider,
	redirectUri: string,
): boolean {
	return OAUTH_ORIGINS.some(
		(origin) => redirectUri === `${origin}/connections/${provider}/callback`,
	);
}

const CONFIG = {
	linear: {
		authorize: "https://linear.app/oauth/authorize",
		token: "https://api.linear.app/oauth/token",
		scope: "read,write",
		clientId: "LINEAR_OAUTH_CLIENT_ID",
		clientSecret: "LINEAR_OAUTH_CLIENT_SECRET",
	},
	github: {
		authorize: "https://github.com/login/oauth/authorize",
		token: "https://github.com/login/oauth/access_token",
		scope: "repo",
		clientId: "GITHUB_OAUTH_CLIENT_ID",
		clientSecret: "GITHUB_OAUTH_CLIENT_SECRET",
	},
} as const;

function clientCredentials(provider: OAuthProvider) {
	const config = CONFIG[provider];
	const clientId = process.env[config.clientId];
	const clientSecret = process.env[config.clientSecret];
	if (!clientId || !clientSecret) throw appError("actionUnavailable");
	return { clientId, clientSecret };
}

export function authorizeUrl(
	provider: OAuthProvider,
	redirectUri: string,
	state: string,
): string {
	const config = CONFIG[provider];
	const url = new URL(config.authorize);
	url.searchParams.set("client_id", clientCredentials(provider).clientId);
	url.searchParams.set("redirect_uri", redirectUri);
	url.searchParams.set("scope", config.scope);
	url.searchParams.set("state", state);
	if (provider === "linear") {
		url.searchParams.set("response_type", "code");
		url.searchParams.set("actor", "user");
		url.searchParams.set("prompt", "consent");
	}
	return url.href;
}

const encoder = new TextEncoder();

function base64Url(bytes: Uint8Array): string {
	return toBase64(bytes)
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
	const padded = text.replace(/-/g, "+").replace(/_/g, "/");
	return fromBase64(padded + "=".repeat((4 - (padded.length % 4)) % 4));
}

/** An HMAC key derived from the encryption key, used only for OAuth state. */
async function stateKey(): Promise<CryptoKey> {
	const raw = process.env.HELM_ENCRYPTION_KEY;
	if (!raw) throw appError("encryptionUnavailable");
	const base = await crypto.subtle.importKey(
		"raw",
		fromBase64(raw.trim()),
		"HKDF",
		false,
		["deriveKey"],
	);
	return crypto.subtle.deriveKey(
		{
			name: "HKDF",
			hash: "SHA-256",
			salt: new Uint8Array(0),
			info: encoder.encode("helm-oauth-state"),
		},
		base,
		{ name: "HMAC", hash: "SHA-256", length: 256 },
		false,
		["sign", "verify"],
	);
}

type State = { owner: string; provider: OAuthProvider; expiresAt: number };

export async function signState(state: State): Promise<string> {
	const nonce = base64Url(crypto.getRandomValues(new Uint8Array(16)));
	const payload = base64Url(
		encoder.encode(JSON.stringify({ ...state, nonce })),
	);
	const signature = new Uint8Array(
		await crypto.subtle.sign("HMAC", await stateKey(), encoder.encode(payload)),
	);
	return `${payload}.${base64Url(signature)}`;
}

export async function verifyState(value: string): Promise<State | null> {
	const [payload, signature, extra] = value.split(".");
	if (!payload || !signature || extra !== undefined) return null;
	try {
		const ok = await crypto.subtle.verify(
			"HMAC",
			await stateKey(),
			fromBase64Url(signature),
			encoder.encode(payload),
		);
		if (!ok) return null;
		const state = JSON.parse(
			new TextDecoder().decode(fromBase64Url(payload)),
		) as State;
		if (typeof state.expiresAt !== "number" || state.expiresAt < Date.now())
			return null;
		return state;
	} catch {
		return null;
	}
}

export type Grant = {
	accessToken: string;
	/** Linear's tokens expire; the refresh token renews them (APP-1051). */
	refreshToken?: string;
	expiresAt?: number;
	scopes: string[];
	account?: string;
};

/** Exchanges the code for a token and reads which account it reaches. */
export async function exchangeCode(
	provider: OAuthProvider,
	code: string,
	redirectUri: string,
): Promise<Grant> {
	const { clientId, clientSecret } = clientCredentials(provider);
	const response = await fetch(CONFIG[provider].token, {
		method: "POST",
		headers: {
			Accept: "application/json",
			"Content-Type": "application/x-www-form-urlencoded",
		},
		body: new URLSearchParams({
			grant_type: "authorization_code",
			code,
			redirect_uri: redirectUri,
			client_id: clientId,
			client_secret: clientSecret,
		}),
	});
	const body = (await response.json().catch(() => ({}))) as {
		access_token?: string;
		refresh_token?: string;
		expires_in?: number;
		scope?: string;
	};
	if (!response.ok || typeof body.access_token !== "string")
		throw appError("invalidInput");
	const scopes = (body.scope ?? "").split(/[\s,]+/).filter(Boolean);
	return {
		accessToken: body.access_token,
		refreshToken:
			typeof body.refresh_token === "string" ? body.refresh_token : undefined,
		expiresAt:
			typeof body.expires_in === "number"
				? Date.now() + body.expires_in * 1000
				: undefined,
		scopes,
		account: await accountName(provider, body.access_token),
	};
}

async function accountName(
	provider: OAuthProvider,
	token: string,
): Promise<string | undefined> {
	try {
		if (provider === "github") {
			const response = await fetch("https://api.github.com/user", {
				headers: {
					Authorization: `Bearer ${token}`,
					Accept: "application/vnd.github+json",
					"User-Agent": "Helm",
				},
			});
			const user = (await response.json()) as { login?: string };
			return typeof user.login === "string" ? user.login : undefined;
		}
		const response = await fetch("https://api.linear.app/graphql", {
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ query: "{ organization { urlKey } }" }),
		});
		const result = (await response.json()) as {
			data?: { organization?: { urlKey?: string } };
		};
		return result.data?.organization?.urlKey;
	} catch {
		return undefined;
	}
}

/**
 * Renews an expired access token with its refresh token (Linear's tokens
 * last a day). Linear returns a new refresh token too. Null only when the
 * provider answers `invalid_grant` (the user revoked access, or another run
 * already used this refresh token): the caller checks which.
 */
export async function refreshGrant(
	provider: OAuthProvider,
	refreshToken: string,
): Promise<Omit<Grant, "account" | "scopes"> | null> {
	const { clientId, clientSecret } = clientCredentials(provider);
	let response: Response;
	try {
		response = await fetch(CONFIG[provider].token, {
			method: "POST",
			headers: {
				Accept: "application/json",
				"Content-Type": "application/x-www-form-urlencoded",
			},
			body: new URLSearchParams({
				grant_type: "refresh_token",
				refresh_token: refreshToken,
				client_id: clientId,
				client_secret: clientSecret,
			}),
			signal: AbortSignal.timeout(15_000),
		});
	} catch {
		throw appError("providerUnreachable");
	}
	const body = (await response.json().catch(() => ({}))) as {
		access_token?: string;
		refresh_token?: string;
		expires_in?: number;
		error?: string;
	};
	// Only a refused grant is gone; a misconfigured client (invalid_client)
	// must not revoke every user's connection.
	if (
		(response.status === 400 || response.status === 401) &&
		body.error === "invalid_grant"
	)
		return null;
	if (!response.ok || typeof body.access_token !== "string")
		throw appError("providerUnreachable");
	return {
		accessToken: body.access_token,
		refreshToken:
			typeof body.refresh_token === "string" ? body.refresh_token : undefined,
		expiresAt:
			typeof body.expires_in === "number"
				? Date.now() + body.expires_in * 1000
				: undefined,
	};
}
