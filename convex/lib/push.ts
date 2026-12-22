import { fmt } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import type { Section } from "@helm/core/model";
import {
	isExpoPushToken,
	PUSH_BURST,
	type PushSettings,
	pushBody,
	pushKeyFor,
} from "@helm/core/push";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { DEFAULT_QUIET_HOURS } from "../settings";

/** One message for Expo's push service. */
export type PushMessage = {
	to: string;
	title: string;
	body: string;
	sound: "default";
	/** `itemId` opens the item on tap; a summary's `section` opens the section. */
	data: { itemId?: string; section?: Section };
};

type Opened = Pick<
	Doc<"items">,
	"_id" | "owner" | "section" | "title" | "uncertainty" | "status"
>;

/**
 * Queues a notification for an item that just opened (APP-2016), to each of
 * its owner's iPhones with an Expo push token, when its section is switched
 * on in Meldingen and it is not quiet hours where the owner lives. Call it in
 * the mutation that inserts or reopens the item, so the send is queued in the
 * same transaction.
 */
export async function queuePushes(ctx: MutationCtx, items: Opened[]) {
	const byOwner = new Map<string, Opened[]>();
	for (const item of items) {
		if (item.status !== "open") continue;
		byOwner.set(item.owner, [...(byOwner.get(item.owner) ?? []), item]);
	}
	for (const [owner, opened] of byOwner) await queueFor(ctx, owner, opened);
}

/** What decides a notification for `owner` right now: toggles, quiet hours, zone. */
export async function pushContext(
	ctx: QueryCtx,
	owner: string,
): Promise<{ settings: PushSettings; profile: Doc<"profiles"> | null } | null> {
	const row = await ctx.db
		.query("settings")
		.withIndex("by_owner", (q) => q.eq("owner", owner))
		.unique();
	// Every section is off by default: no row, no notifications.
	if (!row) return null;
	const profile = await ctx.db
		.query("profiles")
		.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", owner))
		.unique();
	return {
		settings: {
			sections: row.notifications.map((n) => n.section),
			unsure: row.notifyUnsure !== undefined,
			quietHours: row.quietHours ?? DEFAULT_QUIET_HOURS,
		},
		profile,
	};
}

/**
 * A section's summary stands for unsure rows when it is Triaged: the only
 * Triaged rows that notify.
 */
export function summaryItem(section: Section) {
	return { section, uncertainty: section === "triaged" ? "unsure" : undefined };
}

async function queueFor(ctx: MutationCtx, owner: string, items: Opened[]) {
	const context = await pushContext(ctx, owner);
	if (!context) return;
	const { settings, profile } = context;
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
	const titleOf = (section: Section) =>
		section === "triaged" ? m.push.unsure : m.sections[section];
	const bySection = new Map<Section, Opened[]>();
	for (const item of due)
		bySection.set(item.section, [...(bySection.get(item.section) ?? []), item]);
	// More than `PUSH_BURST` in one section (a source's first sync) send one
	// summary whose tap opens that section, where they all are.
	type Content = Omit<PushMessage, "to" | "sound">;
	const contents = [...bySection].flatMap(([section, opened]): Content[] =>
		opened.length > PUSH_BURST
			? [
					{
						title: titleOf(section),
						body: fmt(m.push.summary, { n: opened.length }),
						data: { section },
					},
				]
			: opened.map((item) => ({
					title: titleOf(section),
					body: pushBody(item.title),
					data: { itemId: item._id as string },
				})),
	);
	const messages: PushMessage[] = contents.flatMap((content) =>
		recipients.map((to) => ({ to, sound: "default" as const, ...content })),
	);
	await ctx.scheduler.runAfter(0, internal.push.send, {
		owner,
		messages,
		attempt: 0,
	});
}
