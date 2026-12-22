import { isExpoPushToken } from "@helm/core/push";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { requireAppCaller } from "./lib/auth";
import { fromBase64 } from "./lib/crypto";
import { appError } from "./lib/errors";
import { text } from "./lib/items";
import { makeRoomForDevice } from "./lib/limits";
import { requireRecentSignIn } from "./lib/recentSignIn";

const deviceValidator = v.object({
	id: v.id("devices"),
	installationId: v.string(),
	name: v.optional(v.string()),
	hasPush: v.boolean(),
	hasLiveActivity: v.boolean(),
	/** Face ID can sign merge and release answers on this device. */
	hasDeviceKey: v.boolean(),
	registeredAt: v.number(),
	lastSeenAt: v.number(),
});

function publicDevice(device: Doc<"devices">) {
	return {
		id: device._id,
		installationId: device.installationId,
		name: device.name,
		hasPush:
			device.pushToken !== undefined && isExpoPushToken(device.pushToken),
		hasLiveActivity: device.liveActivityToken !== undefined,
		hasDeviceKey: device.publicKey !== undefined,
		registeredAt: device.registeredAt,
		lastSeenAt: device.lastSeenAt,
	};
}

function ownDevice(ctx: QueryCtx, owner: string, installationId: string) {
	return ctx.db
		.query("devices")
		.withIndex("by_owner_installation", (q) =>
			q.eq("owner", owner).eq("installationId", installationId),
		)
		.unique();
}

function installation(value: string) {
	const id = text(value, 100);
	if (!id) throw appError("invalidInput");
	return id;
}

function token(value: string | undefined) {
	return text(value, 400);
}

/**
 * An Expo push token, or nothing (APP-2016). An app from before Helm sent
 * through Expo registers the raw APNs token, which no sender can use.
 */
function pushToken(value: string | undefined) {
	const cleaned = token(value);
	return cleaned && isExpoPushToken(cleaned) ? cleaned : undefined;
}

/**
 * A push token reaches one install. When this install registers, no other
 * row may still send to it: not this install under the account that used the
 * phone before (it signed out, or another account signed in, also with
 * alerts off), and not another row holding the same token.
 */
async function releaseElsewhere(
	ctx: MutationCtx,
	owner: string,
	installationId: string,
	push: string | undefined,
) {
	const stale = await ctx.db
		.query("devices")
		.withIndex("by_installation", (q) => q.eq("installationId", installationId))
		.collect();
	if (push)
		stale.push(
			...(await ctx.db
				.query("devices")
				.withIndex("by_pushToken", (q) => q.eq("pushToken", push))
				.collect()),
		);
	for (const other of stale) {
		const own =
			other.owner === owner && other.installationId === installationId;
		if (own || other.pushToken === undefined) continue;
		await ctx.db.patch(other._id, {
			pushToken: undefined,
			updatedAt: Date.now(),
		});
	}
}

/** The caller's iPhones (Instellingen › Meldingen › Toestellen). */
export const list = query({
	args: {},
	returns: v.array(deviceValidator),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		const rows = await ctx.db
			.query("devices")
			.withIndex("by_owner", (q) => q.eq("owner", caller.userId))
			.collect();
		return rows.map(publicDevice);
	},
});

/**
 * Registers this iPhone, or refreshes its push and Live Activity tokens.
 * Call on every launch; it also marks the device as seen.
 */
export const register = mutation({
	args: {
		installationId: v.string(),
		name: v.optional(v.string()),
		pushToken: v.optional(v.string()),
		liveActivityToken: v.optional(v.string()),
	},
	returns: deviceValidator,
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		const installationId = installation(args.installationId);
		const existing = await ownDevice(ctx, caller.userId, installationId);
		const now = Date.now();
		const push = pushToken(args.pushToken);
		await releaseElsewhere(ctx, caller.userId, installationId, push);
		const fields = {
			name: text(args.name, 120) ?? existing?.name,
			pushToken: push ?? existing?.pushToken,
			liveActivityToken:
				token(args.liveActivityToken) ?? existing?.liveActivityToken,
			updatedAt: now,
			lastSeenAt: now,
		};
		if (existing) await ctx.db.patch(existing._id, fields);
		else {
			await refuseIfDeleted(ctx, caller.userId);
			await makeRoomForDevice(ctx, caller.userId);
			await ctx.db.insert("devices", {
				owner: caller.userId,
				installationId,
				registeredAt: now,
				...fields,
			});
		}
		const device = await ownDevice(ctx, caller.userId, installationId);
		if (!device) throw appError("notFound");
		return publicDevice(device);
	},
});

/**
 * Stores the device's Secure Enclave public key (P-256, SPKI, base64) that
 * signs merge and release answers behind Face ID. Only after a sign-in in
 * the last five minutes (`sessionToken`, see `lib/recentSignIn.ts`), so a
 * stolen session cannot plant its own key.
 */
export const setDeviceKey = action({
	args: {
		installationId: v.string(),
		publicKey: v.string(),
		sessionToken: v.string(),
	},
	returns: deviceValidator,
	handler: async (
		ctx,
		{ sessionToken, ...args },
	): Promise<Infer<typeof deviceValidator>> => {
		const caller = await requireAppCaller(ctx);
		await requireRecentSignIn(sessionToken, caller.userId);
		return await ctx.runMutation(internal.devices.storeDeviceKey, args);
	},
});

export const storeDeviceKey = internalMutation({
	args: { installationId: v.string(), publicKey: v.string() },
	returns: deviceValidator,
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		const device = await ownDevice(
			ctx,
			caller.userId,
			installation(args.installationId),
		);
		if (!device) throw appError("deviceUnknown");
		const publicKey = args.publicKey.trim();
		let bytes: Uint8Array;
		try {
			bytes = fromBase64(publicKey);
		} catch {
			throw appError("invalidInput");
		}
		// An uncompressed P-256 SPKI is 91 bytes.
		if (bytes.length !== 91) throw appError("invalidInput");
		// A new key starts without a Face ID window.
		await ctx.db.patch(device._id, {
			publicKey,
			confirmedAt: undefined,
			updatedAt: Date.now(),
		});
		const updated = await ctx.db.get(device._id);
		if (!updated) throw appError("notFound");
		return publicDevice(updated);
	},
});

/**
 * Sign-out: this install stops receiving the caller's notifications
 * (APP-2016). The row stays, so its device key and name survive.
 */
export const releasePush = mutation({
	args: { installationId: v.string() },
	returns: v.null(),
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		const device = await ownDevice(
			ctx,
			caller.userId,
			installation(args.installationId),
		);
		if (device?.pushToken !== undefined)
			await ctx.db.patch(device._id, {
				pushToken: undefined,
				updatedAt: Date.now(),
			});
		return null;
	},
});

/** "Verwijder": forgets a device and its tokens and key. */
export const remove = mutation({
	args: { deviceId: v.id("devices") },
	returns: v.null(),
	handler: async (ctx, { deviceId }) => {
		const caller = await requireAppCaller(ctx);
		const device = await ctx.db.get(deviceId);
		if (!device || device.owner !== caller.userId) throw appError("notFound");
		await ctx.db.delete(deviceId);
		return null;
	},
});
