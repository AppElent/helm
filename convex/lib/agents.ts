import { ITEM_STATUSES } from "@helm/core/model";
import { getDocumentSize } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** How many of the newest MCP posts per status name the agents. */
const SCAN_PER_STATUS = 100;
/**
 * The bytes one status reads before it stops: 1 MiB. A status stops after
 * the item that crosses it, and one item can exceed 500 KiB (legacy URLs), so
 * a status reads under 2 MiB and a whole scan under 8 MiB, well under
 * Convex's 16 MiB read limit. Each status has its own share, so a few large
 * open posts never hide an agent whose only post was just resolved.
 */
const SCAN_BYTES_PER_STATUS = 1024 * 1024;

/**
 * The owner's newest MCP posts, newest first, bounded per status by count and
 * bytes so a large history never makes the switches slow or the query fail.
 * The cleanup switches in Verbindingen and the mutation that sets them both
 * name agents from these, so a switch Helm shows is one `setCleanupAgent`
 * accepts. (The "Namens jou" picker has its own bounded scan, APP-2176.)
 */
async function recentMcpPosts(
	ctx: QueryCtx,
	owner: string,
): Promise<Doc<"items">[]> {
	const posts: Doc<"items">[] = [];
	for (const status of ITEM_STATUSES) {
		let taken = 0;
		let bytes = 0;
		for await (const item of ctx.db
			.query("items")
			.withIndex("by_owner_status_origin_created", (q) =>
				q.eq("owner", owner).eq("status", status).eq("origin.type", "mcp"),
			)
			.order("desc")) {
			posts.push(item);
			bytes += getDocumentSize(item);
			if (++taken >= SCAN_PER_STATUS || bytes >= SCAN_BYTES_PER_STATUS) break;
		}
	}
	return posts.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * The connected agents among `posts` (newest first), by OAuth client id, with
 * the name they last posted under (the client id when they gave none).
 */
function agentsOf(
	posts: readonly Doc<"items">[],
): { clientId: string; name: string }[] {
	const agents = new Map<string, string>();
	for (const { origin } of posts)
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
