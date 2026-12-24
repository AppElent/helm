import { ITEM_STATUSES, type ItemStatus } from "@helm/core/model";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** How many of the newest MCP posts per status name the agents. */
const SCAN_PER_STATUS = 100;
/**
 * How many bytes of items one scan reads at most, well under Convex's 16 MiB
 * read limit, so the queries that call it (one of them is in every web
 * snapshot) keep working however large the posts are. Items are capped at
 * about 100 KB each, so the scan stops after the item that crosses it.
 */
const SCAN_BYTES = 4 * 1024 * 1024;

const encoder = new TextEncoder();
function sizeOf(item: Doc<"items">): number {
	return encoder.encode(JSON.stringify(item)).length;
}

/**
 * The owner's newest MCP posts, newest first per status, bounded by count and
 * bytes so a large history never makes a picker slow or the query fail. The
 * "Namens jou" agent picker and the cleanup switches in Verbindingen both name
 * agents from these. Pass `statuses` to skip what the caller already read.
 */
export async function recentMcpPosts(
	ctx: QueryCtx,
	owner: string,
	statuses: readonly ItemStatus[] = ITEM_STATUSES,
): Promise<Doc<"items">[]> {
	const posts: Doc<"items">[] = [];
	let bytes = 0;
	for (const status of statuses) {
		let taken = 0;
		for await (const item of ctx.db
			.query("items")
			.withIndex("by_owner_status_origin_created", (q) =>
				q.eq("owner", owner).eq("status", status).eq("origin.type", "mcp"),
			)
			.order("desc")) {
			posts.push(item);
			bytes += sizeOf(item);
			if (bytes >= SCAN_BYTES) return sorted(posts);
			if (++taken >= SCAN_PER_STATUS) break;
		}
	}
	return sorted(posts);
}

function sorted(posts: Doc<"items">[]) {
	return posts.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * The connected agents among `posts`, newest first, by OAuth client id, with
 * the name they last posted under (the client id when they gave none).
 */
export function agentsOf(
	posts: readonly Doc<"items">[],
): { clientId: string; name: string }[] {
	const agents = new Map<string, string>();
	for (const { origin } of [...posts].sort((a, b) => b.createdAt - a.createdAt))
		if (origin.type === "mcp" && !agents.has(origin.clientId))
			agents.set(origin.clientId, origin.agent ?? origin.clientId);
	return Array.from(agents, ([clientId, name]) => ({ clientId, name }));
}

/** The owner's connected agents that posted lately (`agentsOf`). */
export async function recentAgents(
	ctx: QueryCtx,
	owner: string,
): Promise<{ clientId: string; name: string }[]> {
	return agentsOf(await recentMcpPosts(ctx, owner));
}
