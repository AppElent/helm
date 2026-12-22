import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { deletionOf, refuseIfDeleted } from "./lib/accountDeletion";
import {
	isAllowedUser,
	requireAllowedUserId,
	requireAppCaller,
	requireUserId,
} from "./lib/auth";
import { appError } from "./lib/errors";
import { localeValidator } from "./schema";

const profileValidator = v.object({
	name: v.optional(v.string()),
	locale: localeValidator,
	timezone: v.optional(v.string()),
});

function ownProfile(ctx: QueryCtx, clerkUserId: string) {
	return ctx.db
		.query("profiles")
		.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", clerkUserId))
		.unique();
}

function publicProfile(profile: Doc<"profiles">) {
	return {
		name: profile.name,
		locale: profile.locale,
		timezone: profile.timezone,
	};
}

/**
 * What the signed-in caller may see of Helm: `notAllowed` for an account that
 * is not invited (so the client can say so instead of failing), otherwise the
 * caller's own profile, `null` until `ensure` created it. `userId` is the
 * caller's own Clerk id, so a client can match the answer to its session.
 */
export const viewer = query({
	args: {},
	returns: v.union(
		v.object({ status: v.literal("notAllowed"), userId: v.string() }),
		v.object({
			status: v.literal("allowed"),
			userId: v.string(),
			profile: v.union(profileValidator, v.null()),
			/** The account deleted its Helm data and has not started again. */
			deleted: v.boolean(),
			/** When it did: `restart` names it, so it never clears a later one. */
			deletedAt: v.optional(v.number()),
		}),
	),
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		if (!isAllowedUser(userId)) {
			return { status: "notAllowed" as const, userId };
		}
		const profile = await ownProfile(ctx, userId);
		const deletedAt = await deletionOf(ctx, userId);
		return {
			status: "allowed" as const,
			userId,
			profile: profile ? publicProfile(profile) : null,
			deleted: deletedAt !== null,
			...(deletedAt !== null && { deletedAt }),
		};
	},
});

/**
 * Creates the caller's profile on first sign-in, with the language and time
 * zone of the browser or device. An existing profile is left as it is, so a
 * saved language choice wins over the device on every later sign-in.
 */
export const ensure = mutation({
	args: {
		locale: localeValidator,
		timezone: v.optional(v.string()),
		name: v.optional(v.string()),
	},
	returns: profileValidator,
	handler: async (ctx, args) => {
		const userId = await requireAllowedUserId(ctx);
		const existing = await ownProfile(ctx, userId);
		if (existing) return publicProfile(existing);
		const timezone = args.timezone?.slice(0, 64);
		const name = args.name?.trim().slice(0, 120) || undefined;
		await refuseIfDeleted(ctx, userId);
		const id = await ctx.db.insert("profiles", {
			clerkUserId: userId,
			locale: args.locale,
			timezone,
			name,
			createdAt: Date.now(),
		});
		const created = await ctx.db.get(id);
		if (!created) throw appError("profileMissing");
		return publicProfile(created);
	},
});

/**
 * Starts Helm again after the account deleted its Helm data (APP-1953):
 * removes the deletion marker and creates a fresh profile. Only the Helm app
 * itself, never a connected app, and only on the user's own choice.
 * `deletedAt` is the deletion the user saw (`viewer.deletedAt`): a restart
 * queued on one device never clears a newer deletion made on another.
 */
export const restart = mutation({
	args: {
		locale: localeValidator,
		timezone: v.optional(v.string()),
		name: v.optional(v.string()),
		deletedAt: v.number(),
	},
	returns: profileValidator,
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		const markers = await ctx.db
			.query("accountDeletions")
			.withIndex("by_owner", (q) => q.eq("owner", caller.userId))
			.collect();
		if (markers.some((marker) => marker.deletedAt !== args.deletedAt))
			throw appError("accountDeleted");
		for (const marker of markers) await ctx.db.delete(marker._id);
		const existing = await ownProfile(ctx, caller.userId);
		if (existing) return publicProfile(existing);
		const id = await ctx.db.insert("profiles", {
			clerkUserId: caller.userId,
			locale: args.locale,
			timezone: args.timezone?.slice(0, 64),
			name: args.name?.trim().slice(0, 120) || undefined,
			createdAt: Date.now(),
		});
		const created = await ctx.db.get(id);
		if (!created) throw appError("profileMissing");
		return publicProfile(created);
	},
});

/** Saves the caller's language choice (Instellingen › Taal). */
export const setLocale = mutation({
	args: { locale: localeValidator },
	returns: v.null(),
	handler: async (ctx, { locale }) => {
		const userId = await requireAllowedUserId(ctx);
		const profile = await ownProfile(ctx, userId);
		if (!profile) throw appError("profileMissing");
		await ctx.db.patch(profile._id, { locale });
		return null;
	},
});
