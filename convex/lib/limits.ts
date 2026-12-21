import { ITEM_STATUSES, USER_LIMITS } from "@helm/core/model";
import { SOURCE_MAX_ENABLED } from "@helm/core/sources";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { appError } from "./errors";

/** The origins of a posted item, as opposed to an issue pulled by a source. */
const POSTED_ORIGINS = ["mcp", "app"] as const;

const HOUR_MS = 60 * 60 * 1000;

/**
 * Refuses a new posted item when the owner is at a per-account limit
 * (`USER_LIMITS`): too many open posted items (`openItemsLimit`) or too many
 * posts in the last hour (`postRateLimit`). Call it after the dedupeKey
 * lookup, so a retry of an earlier post still returns that item. Reads at
 * most `openPosted + postsPerHour` items, each once: the open ones serve
 * both counts.
 */
export async function assertCanPost(ctx: QueryCtx, owner: string) {
	const since = Date.now() - HOUR_MS;
	let open = 0;
	let recent = 0;
	for (const origin of POSTED_ORIGINS) {
		const rows = await ctx.db
			.query("items")
			.withIndex("by_owner_status_origin_created", (q) =>
				q.eq("owner", owner).eq("status", "open").eq("origin.type", origin),
			)
			.take(USER_LIMITS.openPosted - open);
		open += rows.length;
		if (open >= USER_LIMITS.openPosted) throw appError("openItemsLimit");
		recent += rows.filter((row) => row.createdAt >= since).length;
	}
	if (recent >= USER_LIMITS.postsPerHour) throw appError("postRateLimit");
	for (const status of ITEM_STATUSES) {
		if (status === "open") continue;
		for (const origin of POSTED_ORIGINS) {
			const rows = await ctx.db
				.query("items")
				.withIndex("by_owner_status_origin_created", (q) =>
					q
						.eq("owner", owner)
						.eq("status", status)
						.eq("origin.type", origin)
						.gte("createdAt", since),
				)
				.take(USER_LIMITS.postsPerHour - recent);
			recent += rows.length;
			if (recent >= USER_LIMITS.postsPerHour) throw appError("postRateLimit");
		}
	}
}

/**
 * Refuses to create or enable one more source than `SOURCE_MAX_ENABLED`
 * (`sourcesLimit`). `except` is the source being saved, which may already be
 * one of the enabled ones.
 */
export async function assertCanEnableSource(
	ctx: QueryCtx,
	owner: string,
	except?: Id<"sources">,
) {
	const enabled = await ctx.db
		.query("sources")
		.withIndex("by_owner_enabled", (q) =>
			q.eq("owner", owner).eq("enabled", true),
		)
		.take(SOURCE_MAX_ENABLED + 1);
	const others = enabled.filter((row) => row._id !== except);
	if (others.length >= SOURCE_MAX_ENABLED) throw appError("sourcesLimit");
}
