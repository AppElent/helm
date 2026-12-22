import { fmt } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import {
	isExpoPushToken,
	PUSH_BURST,
	type PushSettings,
	pushBody,
	pushKeyFor,
} from "@helm/core/push";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { DEFAULT_QUIET_HOURS } from "../settings";

/** One message for Expo's push service; `data.itemId` opens the item on tap. */
export type PushMessage = {
	to: string;
	title: string;
	body: string;
	sound: "default";
	data: { itemId?: string };
};

type Opened = Pick<
	Doc<"items">,
	"_id" | "owner" | "section" | "title" | "uncertainty" | "status"
>;

/**
 * Queues a notification for an item that just opened (APP-2016), to each of
 * its owner's iPhones with an Expo push token, when its section is switched
 * on in Meldingen and it is not quiet hours where the owner lives. Call it in
 * the mutation that inserts the item, so the send is queued in the same
 * transaction. More than `PUSH_BURST` items at once (a source's first sync)
 * send one summary instead.
 */
export async function queuePushes(ctx: MutationCtx, items: Opened[]) {
	const byOwner = new Map<string, Opened[]>();
	for (const item of items) {
		if (item.status !== "open") continue;
		byOwner.set(item.owner, [...(byOwner.get(item.owner) ?? []), item]);
	}
	for (const [owner, opened] of byOwner) await queueFor(ctx, owner, opened);
}

async function queueFor(ctx: MutationCtx, owner: string, items: Opened[]) {
	const row = await ctx.db
		.query("settings")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.unique();
	// Every section is off by default: no row, no notifications.
	if (!row) return;
	const settings: PushSettings = {
		sections: row.notifications.map((n) => n.section),
		unsure: row.notifyUnsure !== undefined,
		quietHours: row.quietHours ?? DEFAULT_QUIET_HOURS,
	};
	const profile = await ctx.db
		.query("profiles")
		.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", owner))
		.unique();
	const now = Date.now();
	const due = items.filter(
		(item) => pushKeyFor(item, settings, now, profile?.timezone) !== null,
	);
	if (due.length === 0) return;
	const tokens = (
		await ctx.db
			.query("devices")
			.withIndex("by_owner", (q) => q.eq("owner", owner))
			.collect()
	)
		.map((device) => device.pushToken)
		.filter((token): token is string => !!token && isExpoPushToken(token));
	const recipients = [...new Set(tokens)];
	if (recipients.length === 0) return;
	const m = MESSAGES[profile?.locale ?? "nl"];
	// A summary carries no item: its tap opens Helm on Nu, where they all are.
	const contents =
		due.length > PUSH_BURST
			? [
					{
						title: "Helm",
						body: fmt(m.push.summary, { n: due.length }),
						data: {},
					},
				]
			: due.map((item) => ({
					title:
						item.section === "triaged"
							? m.push.unsure
							: m.sections[item.section],
					body: pushBody(item.title),
					data: { itemId: item._id as string },
				}));
	const messages: PushMessage[] = contents.flatMap((content) =>
		recipients.map((to) => ({ to, sound: "default" as const, ...content })),
	);
	await ctx.scheduler.runAfter(0, internal.push.send, {
		owner,
		messages,
		attempt: 0,
	});
}
