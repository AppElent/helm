import { fmt } from "@helm/core/i18n";
import { MESSAGES } from "@helm/core/messages";
import { DEFAULT_SECTION, LIMITS, PROMPT_KINDS } from "@helm/core/model";
import { planDetails } from "@helm/core/rich-text";
import { type Infer, v } from "convex/values";
import { internalMutation, mutation } from "./_generated/server";
import { appKeyOf, nextVersion } from "./items";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { requireCaller } from "./lib/auth";
import { canonicalJson, sha256Hex } from "./lib/crypto";
import { appError } from "./lib/errors";
import {
	audit,
	publicItem,
	publicItemValidator,
	requiredText,
	text,
} from "./lib/items";
import { admitPost, closedPost, openedPost } from "./lib/limits";
import { queuePushes } from "./lib/push";

/** The longest tool name and folder a prompt shows. */
const TOOL_MAX = 80;
const FOLDER_MAX = 500;
const SESSION_MAX = 200;

/**
 * How long a plan or permission prompt stays open in Helm (APP-1898). The
 * plugin keeps its open prompts in memory, so a killed session or a reloaded
 * plugin cannot close them; the hourly sweep does, this long after the post.
 * Long enough to answer a prompt from the evening the next morning. A live
 * session whose prompt is closed here keeps it in the terminal.
 */
export const PROMPT_OPEN_MS = 24 * 60 * 60_000;
/** Prompts one sweep closes; the next hour takes the rest. */
const SWEEP_BATCH = 100;

const postPromptResult = v.object({
	item: publicItemValidator,
	/** False when the dedupeKey matched an earlier post with the same input. */
	created: v.boolean(),
});

/**
 * Puts a Claude Code plan review or permission prompt in the caller's inbox
 * (MCP `post_prompt`, APP-1170). The plugin sends only what Claude Code
 * asks about; Helm writes the title, question, reason and options in the
 * owner's language, so the agent cannot word the buttons. Idempotent on
 * `dedupeKey`, like `post_item`. No callback: the plugin polls `get_item`.
 */
export const post = mutation({
	args: {
		dedupeKey: v.string(),
		kind: v.union(v.literal("plan"), v.literal("permission")),
		/** The plan (Markdown), or the tool's input as the terminal shows it. */
		body: v.string(),
		/** On a permission: the tool, such as Bash. */
		tool: v.optional(v.string()),
		/** The session's working folder, shown under a command. */
		folder: v.optional(v.string()),
		/** The repository folder name: the item's app tag. */
		app: v.optional(v.string()),
		/** The Claude Code session id, kept as the item's `thread` ref. */
		sessionId: v.string(),
		agent: v.optional(v.string()),
	},
	returns: postPromptResult,
	handler: async (ctx, args): Promise<Infer<typeof postPromptResult>> => {
		const caller = await requireCaller(ctx);
		const dedupeKey = requiredText(args.dedupeKey, LIMITS.dedupeKey);
		const sessionId = requiredText(args.sessionId, SESSION_MAX);
		const agent = text(args.agent, LIMITS.agent);
		const app = text(args.app, LIMITS.app);
		const tool =
			args.kind === "permission"
				? requiredText(args.tool ?? "", TOOL_MAX)
				: undefined;
		// The card splits its subline at " · ": a tool name may not fake the folder.
		if (tool && /[·\n\r]/.test(tool)) throw appError("invalidInput");
		const folder = text(args.folder, FOLDER_MAX);
		// Choice 3A: the whole plan or command, or nothing. The plugin checks
		// the length first and keeps a longer prompt in the terminal.
		// The limit is on what Claude Code wrote, as the plugin counts it; the
		// stored plan may grow a little (`planDetails`).
		if (args.body.length > LIMITS.details) throw appError("invalidInput");
		const body =
			args.kind === "plan" ? planDetails(args.body) : args.body.trimEnd();
		if (!body.trim()) throw appError("invalidInput");
		const postHash = await sha256Hex(
			canonicalJson({
				kind: args.kind,
				body,
				tool,
				folder,
				app,
				sessionId,
				agent,
			}),
		);
		const existing = await ctx.db
			.query("items")
			.withIndex("by_owner_dedupeKey", (q) =>
				q.eq("owner", caller.userId).eq("dedupeKey", dedupeKey),
			)
			.unique();
		if (existing) {
			if (existing.postHash !== postHash) throw appError("dedupeKeyConflict");
			return { item: publicItem(existing), created: false };
		}
		await admitPost(ctx, caller.userId);
		const profile = await ctx.db
			.query("profiles")
			.withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", caller.userId))
			.unique();
		const m = MESSAGES[profile?.locale ?? "nl"].prompt;
		const content =
			args.kind === "plan"
				? {
						title: m.plan.title,
						question: m.plan.question,
						why: m.plan.why,
						summary: undefined,
						options: [
							{ label: m.plan.approve, consequence: m.plan.approveConsequence },
							{ label: m.plan.change, consequence: m.plan.changeConsequence },
							{ label: m.plan.askBack, consequence: m.plan.askBackConsequence },
						],
					}
				: {
						title:
							tool === "Bash"
								? m.permission.titleCommand
								: fmt(m.permission.titleTool, { tool: tool ?? "" }),
						question: m.permission.question,
						why: m.permission.why,
						summary: promptSummary(tool ?? "", folder),
						options: [
							{
								label: m.permission.allow,
								consequence: m.permission.allowConsequence,
							},
							{
								label: m.permission.deny,
								consequence: m.permission.denyConsequence,
							},
						],
					};
		const now = Date.now();
		await refuseIfDeleted(ctx, caller.userId);
		const id = await ctx.db.insert("items", {
			owner: caller.userId,
			origin: caller.clientId
				? { type: "mcp", clientId: caller.clientId, agent }
				: { type: "app" },
			kind: args.kind,
			section: DEFAULT_SECTION[args.kind],
			...content,
			details: body,
			app,
			appKey: appKeyOf(app),
			links: [],
			refs: [{ kind: "thread", provider: "claude", externalId: sessionId }],
			blocksWork: true,
			dedupeKey,
			postHash,
			status: "open",
			createdAt: now,
			updatedAt: now,
		});
		await audit(ctx, {
			owner: caller.userId,
			actor: caller.clientId ? `agent:${caller.clientId}` : "user",
			action: "posted",
			itemId: id,
			detail: agent,
		});
		const item = await ctx.db.get(id);
		if (!item) throw appError("notFound");
		await openedPost(ctx, item);
		await queuePushes(ctx, [item]);
		return { item: publicItem(item), created: true };
	},
});

/** A permission's subline: the tool and the folder (see `promptHeader`). */
function promptSummary(tool: string, folder: string | undefined): string {
	return folder ? `${tool} · ${folder}` : tool;
}

/**
 * Closes plan and permission prompts that are open longer than
 * `PROMPT_OPEN_MS` as `obsolete` (APP-1898): their session is most likely
 * gone. Hourly cron; returns how many it closed.
 */
export const sweep = internalMutation({
	args: {},
	returns: v.number(),
	handler: async (ctx) => {
		const now = Date.now();
		let closed = 0;
		for (const kind of PROMPT_KINDS) {
			const stale = await ctx.db
				.query("items")
				.withIndex("by_status_kind_created", (q) =>
					q
						.eq("status", "open")
						.eq("kind", kind)
						.lt("createdAt", now - PROMPT_OPEN_MS),
				)
				.take(SWEEP_BATCH);
			for (const item of stale) {
				await ctx.db.patch(item._id, {
					status: "resolved",
					outcome: {
						type: "obsolete",
						note: `No answer within ${PROMPT_OPEN_MS / 3_600_000} hours: the Claude Code session is likely gone.`,
					},
					closedAt: now,
					updatedAt: nextVersion(item),
				});
				await closedPost(ctx, item._id);
				await audit(ctx, {
					owner: item.owner,
					actor: "helm",
					action: "resolved",
					itemId: item._id,
					detail: "obsolete",
				});
				closed++;
			}
		}
		return closed;
	},
});
