/**
 * An issues connection's access token, for actions that call the provider
 * (source sync and test, issue route actions). Refreshes an expired OAuth
 * token through `oauth.ts` and stores the new pair; a grant that cannot be
 * refreshed marks the connection revoked.
 */
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import { decryptSecret, encryptSecret } from "./crypto";
import { appError } from "./errors";
import { ProviderError } from "./linear";
import { OAUTH_PROVIDERS, type OAuthProvider, refreshGrant } from "./oauth";

/** Refresh this long before the token expires, so a request never races it. */
const EARLY_MS = 5 * 60_000;

export type ProviderToken = { provider: string; token: string };

/**
 * The token for `connectionId`, which must be the owner's issues connection
 * (`notFound` otherwise). Throws `ProviderError("revoked")` when access is gone and
 * `ProviderError("unreachable")` when it cannot be read or renewed now.
 */
export async function issuesToken(
	ctx: ActionCtx,
	owner: string,
	connectionId: Id<"connections">,
): Promise<ProviderToken> {
	const row = await ctx.runQuery(internal.sync.connectionSecret, {
		owner,
		connectionId,
	});
	if (!row) throw appError("notFound");
	if (row.status === "revoked" || !row.secretCipher)
		throw new ProviderError("revoked");
	const expired =
		row.tokenExpiresAt !== undefined &&
		row.tokenExpiresAt - EARLY_MS < Date.now();
	try {
		if (!expired)
			return {
				provider: row.provider,
				token: await decryptSecret(row.secretCipher),
			};
		if (
			!row.refreshCipher ||
			!(OAUTH_PROVIDERS as readonly string[]).includes(row.provider)
		) {
			await ctx.runMutation(internal.sync.markRevoked, { connectionId });
			throw new ProviderError("revoked");
		}
		const refreshToken = await decryptSecret(row.refreshCipher);
		const grant = await refreshGrant(
			row.provider as OAuthProvider,
			refreshToken,
		);
		if (!grant) {
			// Another run may have used this refresh token first; markRevoked
			// does nothing when the stored one has changed since.
			await ctx.runMutation(internal.sync.markRevoked, {
				connectionId,
				usedRefreshCipher: row.refreshCipher,
			});
			throw new ProviderError("revoked");
		}
		await ctx.runMutation(internal.sync.storeToken, {
			connectionId,
			usedRefreshCipher: row.refreshCipher,
			secretCipher: await encryptSecret(grant.accessToken),
			refreshCipher: grant.refreshToken
				? await encryptSecret(grant.refreshToken)
				: row.refreshCipher,
			tokenExpiresAt: grant.expiresAt,
		});
		return { provider: row.provider, token: grant.accessToken };
	} catch (error) {
		if (error instanceof ProviderError) throw error;
		throw new ProviderError("unreachable");
	}
}
