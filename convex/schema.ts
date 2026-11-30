import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Helm's data model v2 (APP-1045), scaffold slice: only `profiles` (APP-1047).
 * Every other table arrives with APP-1048. Every row has an owner; for
 * `profiles` the owner is the Clerk user itself.
 */
export const localeValidator = v.union(v.literal("nl"), v.literal("en"));

export default defineSchema({
	profiles: defineTable({
		clerkUserId: v.string(),
		name: v.optional(v.string()),
		locale: localeValidator,
		timezone: v.optional(v.string()),
		createdAt: v.number(),
	}).index("by_clerkUserId", ["clerkUserId"]),
});
