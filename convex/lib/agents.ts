import { ITEM_STATUSES } from "@helm/core/model";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** How many of the newest MCP posts per status name the agents. */
const SCAN_PER_STATUS = 100;

/**
 * The owner's newest MCP posts, newest first, bounded so a large history
 * never makes a picker slow. The "Namens jou" agent picker and the cleanup
 * switches in Verbindingen both name agents from these.
 */
export async function recentMcpPosts(
	ctx: QueryCtx,
	owner: string,
): Promise<Doc<"items">[]> {
	const groups = await Promise.all(
		ITEM_STATUSES.map((status) =>
			ctx.db
				.query("items")
				.withIndex("by_owner_status_origin_created", (q) =>
					q.eq("owner", owner).eq("status", status).eq("origin.type", "mcp"),
				)
				.order("desc")
				.take(SCAN_PER_STATUS),
		),
	);
	return groups.flat().sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * The owner's connected agents that posted lately, by OAuth client id, with
 * the name they last posted under (the client id when they gave none).
 */
export async function recentAgents(
	ctx: QueryCtx,
	owner: string,
): Promise<Map<string, string>> {
	const agents = new Map<string, string>();
	for (const { origin } of await recentMcpPosts(ctx, owner))
		if (origin.type === "mcp" && !agents.has(origin.clientId))
			agents.set(origin.clientId, origin.agent ?? origin.clientId);
	return agents;
}
