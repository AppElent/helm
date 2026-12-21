import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { requireUserId } from "./lib/auth";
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
 * The signed-in caller's own profile, `null` until `ensure` created it.
 * `userId` is the caller's own Clerk id, so a client can match the answer to
 * its session. `status` is always "allowed": every signed-in account has its
 * own Helm (APP-1946); app builds from before that still read the field.
 */
export const viewer = query({
	args: {},
	returns: v.object({
		status: v.literal("allowed"),
		userId: v.string(),
		profile: v.union(profileValidator, v.null()),
	}),
	handler: async (ctx) => {
		const userId = await requireUserId(ctx);
		const profile = await ownProfile(ctx, userId);
		return {
			status: "allowed" as const,
			userId,
			profile: profile ? publicProfile(profile) : null,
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
		const userId = await requireUserId(ctx);
		const existing = await ownProfile(ctx, userId);
		if (existing) return publicProfile(existing);
		const timezone = args.timezone?.slice(0, 64);
		const name = args.name?.trim().slice(0, 120) || undefined;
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

/** Saves the caller's language choice (Instellingen › Taal). */
export const setLocale = mutation({
	args: { locale: localeValidator },
	returns: v.null(),
	handler: async (ctx, { locale }) => {
		const userId = await requireUserId(ctx);
		const profile = await ownProfile(ctx, userId);
		if (!profile) throw appError("profileMissing");
		await ctx.db.patch(profile._id, { locale });
		return null;
	},
});
