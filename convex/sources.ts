/**
 * Issue sources in Instellingen › Verbindingen › {provider} › Bronnen
 * (APP-1096, designs/sources/sources_final.md): list, save, delete, test and
 * the pickers' catalog. App only; `sync.ts` runs them every five minutes.
 */
import { SOURCE_LIMITS } from "@helm/core/sources";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	type ActionCtx,
	action,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { requireAppCaller } from "./lib/auth";
import { appError } from "./lib/errors";
import { text } from "./lib/items";
import { catalog, ProviderError, searchIssues } from "./lib/linear";
import { pulledRow } from "./lib/pull";
import { closeSourceItems } from "./lib/sources";
import { issuesToken } from "./lib/tokens";
import {
	issuePriorityValidator,
	sourceFieldsValidator,
	sourceFilterValidator,
	sourceKindValidator,
	sourceSectionValidator,
	sourceUnsureValidator,
	tierValidator,
} from "./lib/validators";

const publicSourceValidator = v.object({
	id: v.id("sources"),
	connectionId: v.id("connections"),
	kind: sourceKindValidator,
	name: v.string(),
	enabled: v.boolean(),
	section: sourceSectionValidator,
	filter: sourceFilterValidator,
	unsure: v.optional(sourceUnsureValidator),
	fields: v.optional(sourceFieldsValidator),
	lastSyncAt: v.optional(v.number()),
	/** A `SOURCE_ERRORS` code while the last sync failed. */
	lastError: v.optional(v.string()),
	lastCount: v.optional(v.number()),
	lastUnsureCount: v.optional(v.number()),
	/** Open rows this source has in Helm now. */
	openCount: v.number(),
	createdAt: v.number(),
	updatedAt: v.number(),
});

function publicSource(row: Doc<"sources">, openCount: number) {
	return {
		id: row._id,
		connectionId: row.connectionId,
		kind: row.kind,
		name: row.name,
		enabled: row.enabled,
		section: row.section === "new" ? ("new" as const) : ("triaged" as const),
		filter: row.filter,
		unsure: row.unsure,
		fields: row.fields,
		lastSyncAt: row.lastSyncAt,
		lastError: row.lastError,
		lastCount: row.lastCount,
		lastUnsureCount: row.lastUnsureCount,
		openCount,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
}

async function openCounts(ctx: QueryCtx, owner: string) {
	const counts = new Map<string, number>();
	for (const section of ["new", "triaged"] as const) {
		const rows = await ctx.db
			.query("items")
			.withIndex("by_owner_section_status", (q) =>
				q.eq("owner", owner).eq("section", section).eq("status", "open"),
			)
			.collect();
		for (const row of rows)
			if (row.origin.type === "pull")
				counts.set(
					row.origin.sourceId,
					(counts.get(row.origin.sourceId) ?? 0) + 1,
				);
	}
	return counts;
}

/** The caller's sources, in creation order. */
export const list = query({
	args: {},
	returns: v.array(publicSourceValidator),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		const rows = await ctx.db
			.query("sources")
			.withIndex("by_owner", (q) => q.eq("owner", caller.userId))
			.collect();
		const counts = await openCounts(ctx, caller.userId);
		return rows
			.sort((a, b) => a.createdAt - b.createdAt)
			.map((row) => publicSource(row, counts.get(row._id) ?? 0));
	},
});

function ids(values: string[] | undefined): string[] | undefined {
	if (values === undefined) return undefined;
	if (values.length > SOURCE_LIMITS.values) throw appError("invalidInput");
	const out = [...new Set(values.map((value) => value.trim()))];
	if (out.some((value) => !value || value.length > SOURCE_LIMITS.id))
		throw appError("invalidInput");
	return out.length ? out : undefined;
}

function id(value: string | undefined): string | undefined {
	const out = text(value, SOURCE_LIMITS.id);
	return out || undefined;
}

type Filter = Infer<typeof sourceFilterValidator>;
type Unsure = Infer<typeof sourceUnsureValidator>;
type Fields = Infer<typeof sourceFieldsValidator>;

/** A clean copy of the rule, or `invalidInput`. */
function cleanFilter(filter: Filter): Filter {
	const age = filter.age;
	if (
		age &&
		(!Number.isFinite(age.hours) ||
			age.hours <= 0 ||
			age.hours > SOURCE_LIMITS.ageHours)
	)
		throw appError("invalidInput");
	return {
		team: id(filter.team),
		project: id(filter.project),
		labels: ids(filter.labels),
		excludeLabels: ids(filter.excludeLabels),
		states: ids(filter.states),
		assignee: id(filter.assignee),
		age: age ? { ...age, hours: Math.round(age.hours) } : undefined,
	};
}

function cleanUnsure(unsure: Unsure | undefined): Unsure | undefined {
	if (!unsure) return undefined;
	const labels = ids(unsure.labels);
	const missing = unsure.missing?.length
		? [...new Set(unsure.missing)]
		: undefined;
	return labels || missing ? { labels, missing } : undefined;
}

function cleanFields(fields: Fields | undefined): Fields | undefined {
	if (!fields) return undefined;
	const app = fields.app
		? fields.app.from === "labelPrefix"
			? {
					from: "labelPrefix" as const,
					prefix:
						text(fields.app.prefix, SOURCE_LIMITS.prefix) ??
						(() => {
							throw appError("invalidInput");
						})(),
				}
			: { from: fields.app.from }
		: undefined;
	const group = (value: { labelGroup: string } | undefined) => {
		const labelGroup = id(value?.labelGroup);
		return labelGroup ? { labelGroup } : undefined;
	};
	return { app, type: group(fields.type), risk: group(fields.risk) };
}

async function ownIssuesConnection(
	ctx: QueryCtx,
	owner: string,
	connectionId: Id<"connections">,
) {
	const connection = await ctx.db.get(connectionId);
	if (!connection || connection.owner !== owner || connection.kind !== "issues")
		throw appError("notFound");
	return connection;
}

/**
 * Creates a source, or changes one when `sourceId` is given, then pulls at
 * once ("Bron bewaard. Helm haalt nu op."). The unsure rule is kept only
 * for Triaged. Turning a source off closes its rows.
 */
export const save = mutation({
	args: {
		sourceId: v.optional(v.id("sources")),
		connectionId: v.id("connections"),
		name: v.string(),
		enabled: v.optional(v.boolean()),
		section: sourceSectionValidator,
		filter: sourceFilterValidator,
		unsure: v.optional(sourceUnsureValidator),
		fields: v.optional(sourceFieldsValidator),
	},
	returns: v.id("sources"),
	handler: async (ctx, args) => {
		const caller = await requireAppCaller(ctx);
		await ownIssuesConnection(ctx, caller.userId, args.connectionId);
		const name = text(args.name, SOURCE_LIMITS.name);
		if (!name) throw appError("invalidInput");
		const fields = {
			name,
			section: args.section,
			filter: cleanFilter(args.filter),
			unsure: args.section === "triaged" ? cleanUnsure(args.unsure) : undefined,
			fields: cleanFields(args.fields),
		};
		const now = Date.now();
		let sourceId: Id<"sources">;
		if (args.sourceId) {
			const row = await ctx.db.get(args.sourceId);
			if (!row || row.owner !== caller.userId) throw appError("notFound");
			if (row.connectionId !== args.connectionId)
				throw appError("invalidInput");
			const enabled = args.enabled ?? row.enabled;
			await ctx.db.patch(row._id, { ...fields, enabled, updatedAt: now });
			if (!enabled) await closeSourceItems(ctx, caller.userId, [row._id]);
			sourceId = row._id;
		} else {
			sourceId = await ctx.db.insert("sources", {
				owner: caller.userId,
				connectionId: args.connectionId,
				kind: "issueQuery",
				enabled: args.enabled ?? true,
				...fields,
				createdAt: now,
				updatedAt: now,
			});
		}
		await ctx.scheduler.runAfter(0, internal.sync.runOwner, {
			owner: caller.userId,
		});
		return sourceId;
	},
});

/** Deletes a source; the issues it put in Nieuw or Triaged leave Helm. */
export const remove = mutation({
	args: { sourceId: v.id("sources") },
	returns: v.null(),
	handler: async (ctx, { sourceId }) => {
		const caller = await requireAppCaller(ctx);
		const row = await ctx.db.get(sourceId);
		if (!row || row.owner !== caller.userId) throw appError("notFound");
		await closeSourceItems(ctx, caller.userId, [row._id]);
		await ctx.db.delete(row._id);
		// Another source may match the same issues: it takes them over now.
		await ctx.scheduler.runAfter(0, internal.sync.runOwner, {
			owner: caller.userId,
		});
		return null;
	},
});

/** "Opnieuw" on the sync-failed banner: pulls every source now. */
export const syncNow = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		await ctx.scheduler.runAfter(0, internal.sync.runOwner, {
			owner: caller.userId,
		});
		return null;
	},
});

/** A provider failure as the keyed error the UI words. */
function providerError(error: unknown): never {
	if (error instanceof ProviderError && error.failure === "revoked")
		throw appError("providerRevoked");
	if (error instanceof ProviderError && error.failure === "invalidRule")
		throw appError("invalidInput");
	throw appError("providerUnreachable");
}

async function linearToken(
	ctx: ActionCtx,
	owner: string,
	connectionId: Id<"connections">,
) {
	let connection: { provider: string; token: string };
	try {
		connection = await issuesToken(ctx, owner, connectionId);
	} catch (error) {
		if (!(error instanceof ProviderError)) throw error;
		return providerError(error);
	}
	if (connection.provider !== "linear") throw appError("actionUnavailable");
	return connection.token;
}

const TEST_ROWS = 5;

const testResultValidator = v.object({
	total: v.number(),
	/** Unsure among the first 200, the ones Helm would show. */
	unsure: v.number(),
	rows: v.array(
		v.object({
			key: v.string(),
			title: v.string(),
			url: v.string(),
			app: v.optional(v.string()),
			tier: v.optional(tierValidator),
			uncertainty: v.optional(v.string()),
			priority: v.optional(issuePriorityValidator),
			type: v.optional(v.string()),
			state: v.optional(v.string()),
			createdAt: v.number(),
		}),
	),
});

/**
 * "Test": runs the form as it is now, saved or not, and stores nothing.
 * Unsure rows come first, as Triaged shows them.
 */
export const test = action({
	args: {
		connectionId: v.id("connections"),
		section: sourceSectionValidator,
		filter: sourceFilterValidator,
		unsure: v.optional(sourceUnsureValidator),
		fields: v.optional(sourceFieldsValidator),
	},
	returns: testResultValidator,
	handler: async (ctx, args): Promise<Infer<typeof testResultValidator>> => {
		const caller = await requireAppCaller(ctx);
		const source = {
			section: args.section,
			filter: cleanFilter(args.filter),
			unsure: args.section === "triaged" ? cleanUnsure(args.unsure) : undefined,
			fields: cleanFields(args.fields),
		};
		const token = await linearToken(ctx, caller.userId, args.connectionId);
		let found: Awaited<ReturnType<typeof searchIssues>>;
		try {
			found = await searchIssues(token, source.filter, Date.now());
		} catch (error) {
			return providerError(error);
		}
		const rows = found.issues.map((issue) => pulledRow(issue, source));
		const unsure = rows.filter((row) => row.uncertainty);
		const shown = [...unsure, ...rows.filter((row) => !row.uncertainty)];
		return {
			total: found.total,
			unsure: unsure.length,
			rows: shown.slice(0, TEST_ROWS).map((row) => ({
				key: row.key,
				title: row.title,
				url: row.url,
				app: row.app,
				tier: row.tier,
				uncertainty: row.uncertainty,
				priority: row.issue.priority,
				type: row.issue.type,
				state: row.issue.state,
				createdAt: row.sourceCreatedAt,
			})),
		};
	},
});

const catalogValidator = v.object({
	viewerId: v.string(),
	teams: v.array(
		v.object({ id: v.string(), key: v.string(), name: v.string() }),
	),
	projects: v.array(v.object({ id: v.string(), name: v.string() })),
	labels: v.array(
		v.object({
			id: v.string(),
			name: v.string(),
			color: v.string(),
			isGroup: v.boolean(),
			parentId: v.optional(v.string()),
			teamId: v.optional(v.string()),
		}),
	),
	states: v.array(
		v.object({
			id: v.string(),
			name: v.string(),
			type: v.string(),
			teamId: v.string(),
		}),
	),
	users: v.array(v.object({ id: v.string(), name: v.string() })),
});

/** What the form's pickers offer: teams, projects, labels, states and people. */
export const options = action({
	args: { connectionId: v.id("connections") },
	returns: catalogValidator,
	handler: async (
		ctx,
		{ connectionId },
	): Promise<Infer<typeof catalogValidator>> => {
		const caller = await requireAppCaller(ctx);
		const token = await linearToken(ctx, caller.userId, connectionId);
		try {
			return await catalog(token);
		} catch (error) {
			return providerError(error);
		}
	},
});
