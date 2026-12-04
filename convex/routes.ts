import {
	isDeliverableAction,
	LIMITS,
	ROUTE_ACTION_CONNECTION_KIND,
} from "@helm/core/model";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { requireAppCaller } from "./lib/auth";
import { appError } from "./lib/errors";
import { text } from "./lib/items";
import { routeActionValidator, routeMatchValidator } from "./lib/validators";

const publicRouteValidator = v.object({
	id: v.id("routes"),
	name: v.string(),
	match: routeMatchValidator,
	actions: v.array(routeActionValidator),
	order: v.number(),
	enabled: v.boolean(),
	updatedAt: v.number(),
	/** Deliveries in the last seven days ("{n} geleverd, {m} mislukt"). */
	lastWeek: v.object({ done: v.number(), failed: v.number() }),
});

/** The caller's routes, in the order they are tried. */
export const list = query({
	args: {},
	returns: v.array(publicRouteValidator),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		const routes = await ctx.db
			.query("routes")
			.withIndex("by_owner_order", (q) => q.eq("owner", caller.userId))
			.collect();
		const since = Date.now() - 7 * 24 * 60 * 60_000;
		const recent = await ctx.db
			.query("deliveries")
			.withIndex("by_owner_created", (q) =>
				q.eq("owner", caller.userId).gte("createdAt", since),
			)
			.collect();
		return routes.map((route) => {
			const mine = recent.filter((d) => d.routeId === route._id);
			return {
				id: route._id,
				name: route.name,
				match: route.match,
				actions: route.actions,
				order: route.order,
				enabled: route.enabled,
				updatedAt: route.updatedAt,
				lastWeek: {
					done: mine.filter((d) => d.state === "done").length,
					failed: mine.filter((d) => d.state === "failed").length,
				},
			};
		});
	},
});

async function checkActions(
	ctx: {
		db: {
			get: (
				id: Doc<"connections">["_id"],
			) => Promise<Doc<"connections"> | null>;
		};
	},
	owner: string,
	actions: Doc<"routes">["actions"],
) {
	if (actions.length > 10) throw appError("invalidInput");
	for (const action of actions) {
		if (!isDeliverableAction(action.type)) throw appError("actionUnavailable");
		const connection = await ctx.db.get(action.connectionId);
		if (
			!connection ||
			connection.owner !== owner ||
			connection.kind !== ROUTE_ACTION_CONNECTION_KIND[action.type]
		)
			throw appError("notFound");
		if (action.template) {
			for (const value of [action.template.nl, action.template.en])
				if (value !== undefined && value.length > LIMITS.comment)
					throw appError("invalidInput");
		}
		if (action.value !== undefined && action.value.length > LIMITS.name)
			throw appError("invalidInput");
	}
}

/**
 * Creates a route, or changes one when `routeId` is given. Actions Helm
 * cannot deliver yet fail with `actionUnavailable` (error actions arrive
 * with APP-1051; issue actions deliver to Linear since APP-1096).
 */
export const save = mutation({
	args: {
		routeId: v.optional(v.id("routes")),
		name: v.string(),
		match: routeMatchValidator,
		actions: v.array(routeActionValidator),
		enabled: v.optional(v.boolean()),
		order: v.optional(v.number()),
	},
	returns: v.id("routes"),
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		const name = text(args.name, LIMITS.name);
		if (!name) throw appError("invalidInput");
		await checkActions(ctx, caller.userId, args.actions);
		const now = Date.now();
		const match = { ...args.match, app: text(args.match.app, LIMITS.app) };
		if (args.routeId) {
			const route = await ctx.db.get(args.routeId);
			if (!route || route.owner !== caller.userId) throw appError("notFound");
			await ctx.db.patch(route._id, {
				name,
				match,
				actions: args.actions,
				enabled: args.enabled ?? route.enabled,
				order: args.order ?? route.order,
				updatedAt: now,
			});
			return route._id;
		}
		const existing = await ctx.db
			.query("routes")
			.withIndex("by_owner_order", (q) => q.eq("owner", caller.userId))
			.collect();
		return await ctx.db.insert("routes", {
			owner: caller.userId,
			name,
			match,
			actions: args.actions,
			enabled: args.enabled ?? true,
			order: args.order ?? existing.length,
			createdAt: now,
			updatedAt: now,
		});
	},
});

export const remove = mutation({
	args: { routeId: v.id("routes") },
	returns: v.null(),
	handler: async (ctx, { routeId }) => {
		const caller = await requireAppCaller(ctx);
		const route = await ctx.db.get(routeId);
		if (!route || route.owner !== caller.userId) throw appError("notFound");
		await ctx.db.delete(routeId);
		return null;
	},
});
