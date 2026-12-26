import { ITEM_STATUSES } from "@helm/core/model";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** How many of the newest MCP posts per status name the agents. */
const SCAN_PER_STATUS = 100;
/**
 * How many bytes of items one status reads at most: 1 MiB, so a whole scan
 * stays near 4 MiB, well under Convex's 16 MiB read limit, however large the
 * posts are. Each status has its own share, so a few large open posts never
 * hide an agent whose only post was just resolved. Items are capped at about
 * 100 KB each, and a status stops after the item that crosses its share.
 */
const SCAN_BYTES_PER_STATUS = 1024 * 1024;

const encoder = new TextEncoder();
function sizeOf(item: Doc<"items">): number {
	return encoder.encode(JSON.stringify(item)).length;
}

/**
 * The owner's newest MCP posts, newest first, bounded per status by count and
 * bytes so a large history never makes a picker slow or the query fail. The
 * "Namens jou" agent picker, the cleanup switches in Verbindingen and the
 * mutation that sets them all name agents from these, so a switch Helm shows
 * is one `setCleanupAgent` accepts.
 */
export async function recentMcpPosts(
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
			bytes += sizeOf(item);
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
