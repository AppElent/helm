import type { Section } from "@helm/core/model";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { requireAppCaller, requireCaller } from "./lib/auth";
import { appError } from "./lib/errors";
import { sectionValidator } from "./lib/validators";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DEFAULT_QUIET_HOURS = {
	enabled: false,
	from: "22:00",
	to: "07:30",
};

const settingsValidator = v.object({
	/** Sections with notifications on, and since when; all off by default. */
	notifications: v.array(
		v.object({ section: sectionValidator, since: v.number() }),
	),
	notifyUnsure: v.union(v.number(), v.null()),
	liveActivity: v.boolean(),
	quietHours: v.object({
		enabled: v.boolean(),
		from: v.string(),
		to: v.string(),
	}),
	hiddenSections: v.array(sectionValidator),
	t3Factory: v.boolean(),
});

function publicSettings(row: Doc<"settings"> | null) {
	return {
		notifications: row?.notifications ?? [],
		notifyUnsure: row?.notifyUnsure ?? null,
		liveActivity: row?.liveActivity ?? false,
		quietHours: row?.quietHours ?? DEFAULT_QUIET_HOURS,
		hiddenSections: row?.hiddenSections ?? [],
		t3Factory: row?.t3Factory ?? false,
	};
}

function ownSettings(ctx: QueryCtx, owner: string) {
	return ctx.db
		.query("settings")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.unique();
}

/** The caller's settings; every default when nothing was saved yet. */
export const get = query({
	args: {},
	returns: settingsValidator,
	handler: async (ctx) => {
		const caller = await requireCaller(ctx);
		return publicSettings(await ownSettings(ctx, caller.userId));
	},
});

/** Changes only the settings passed (Instellingen › Meldingen, Secties). */
export const update = mutation({
	args: {
		/** Turn notifications for one section on or off. */
		notification: v.optional(
			v.object({ section: sectionValidator, enabled: v.boolean() }),
		),
		notifyUnsure: v.optional(v.boolean()),
		liveActivity: v.optional(v.boolean()),
		quietHours: v.optional(
			v.object({ enabled: v.boolean(), from: v.string(), to: v.string() }),
		),
		hiddenSections: v.optional(v.array(sectionValidator)),
		/** "Open in T3" with the factory's runbook and repositories (APP-1960). */
		t3Factory: v.optional(v.boolean()),
	},
	returns: settingsValidator,
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		if (
			args.quietHours &&
			!(TIME.test(args.quietHours.from) && TIME.test(args.quietHours.to))
		)
			throw appError("invalidInput");
		const existing = await ownSettings(ctx, caller.userId);
		const current = publicSettings(existing);
		const now = Date.now();
		let notifications = current.notifications;
		if (args.notification) {
			const { section, enabled } = args.notification;
			notifications = notifications.filter((n) => n.section !== section);
			if (enabled) {
				const before = current.notifications.find((n) => n.section === section);
				notifications.push({ section, since: before?.since ?? now });
			}
		}
		const next = {
			notifications,
			notifyUnsure:
				args.notifyUnsure === undefined
					? (existing?.notifyUnsure ?? undefined)
					: args.notifyUnsure
						? (existing?.notifyUnsure ?? now)
						: undefined,
			liveActivity: args.liveActivity ?? current.liveActivity,
			quietHours: args.quietHours ?? current.quietHours,
			hiddenSections: args.hiddenSections
				? ([...new Set(args.hiddenSections)] as Section[])
				: current.hiddenSections,
			// Stored only once the user sets it, so other saves add no field.
			t3Factory: args.t3Factory ?? existing?.t3Factory,
			updatedAt: now,
		};
		if (existing) await ctx.db.patch(existing._id, next);
		else {
			await refuseIfDeleted(ctx, caller.userId);
			await ctx.db.insert("settings", { owner: caller.userId, ...next });
		}
		return publicSettings(await ownSettings(ctx, caller.userId));
	},
});
