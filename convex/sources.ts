/**
 * Issue sources in Instellingen › Verbindingen › {provider} › Bronnen
 * (APP-1096, designs/sources/sources_final.md): list, save, delete, test and
 * the pickers' catalog, and Triaged's field edits on the rows they pull
 * (APP-1198). App only; `sync.ts` runs them every five minutes.
 */
import { LIMITS, TIERS, type Tier } from "@helm/core/model";
import {
	ISSUE_PRIORITIES,
	type IssuePriority,
	prefixLabelApp,
	riskTier,
	SOURCE_LIMITS,
} from "@helm/core/sources";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	type ActionCtx,
	action,
	internalMutation,
	internalQuery,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { refuseIfDeleted } from "./lib/accountDeletion";
import { requireAppCaller } from "./lib/auth";
import {
	type Confinement,
	linearConfinement,
	teamAllowed,
} from "./lib/confine";
import {
	currentRules,
	EDITED,
	type EditDetail,
	editRule,
	legacyBudget,
	recordEdit,
	rowHistory,
} from "./lib/edits";
import { appError } from "./lib/errors";
import { audit, text } from "./lib/items";
import {
	assertCanAddSource,
	assertCanEnableSource,
	requestSync,
} from "./lib/limits";
import {
	catalog,
	type IssueEdit,
	issueTeamId,
	type LinearCatalog,
	ProviderError,
	searchIssues,
	setGroupLabel,
	setIssuePriority,
	setIssueProject,
	setPrefixLabel,
} from "./lib/linear";
import { PRIORITY_NUMBERS, pulledRow } from "./lib/pull";
import { closeSourceItems, nextVersion } from "./lib/sources";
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
		// The dev test identity saves only sources of its test team.
		if (!teamAllowed(linearConfinement(caller.userId), fields.filter.team))
			throw appError("invalidInput");
		const now = Date.now();
		let sourceId: Id<"sources">;
		if (args.sourceId) {
			const row = await ctx.db.get(args.sourceId);
			if (!row || row.owner !== caller.userId) throw appError("notFound");
			if (row.connectionId !== args.connectionId)
				throw appError("invalidInput");
			const enabled = args.enabled ?? row.enabled;
			if (enabled && !row.enabled)
				await assertCanEnableSource(ctx, caller.userId, row._id);
			await ctx.db.patch(row._id, { ...fields, enabled, updatedAt: now });
			if (!enabled) await closeSourceItems(ctx, caller.userId, [row._id]);
			sourceId = row._id;
		} else {
			await refuseIfDeleted(ctx, caller.userId);
			await assertCanAddSource(ctx, caller.userId);
			if (args.enabled ?? true) await assertCanEnableSource(ctx, caller.userId);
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
		await requestSync(ctx, caller.userId);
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
		await requestSync(ctx, caller.userId);
		return null;
	},
});

/** "Opnieuw" on the sync-failed banner: pulls every source now. */
export const syncNow = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const caller = await requireAppCaller(ctx);
		await requestSync(ctx, caller.userId);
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
		// The dev test identity tests only rules for its test team.
		const confinement = linearConfinement(caller.userId);
		if (!teamAllowed(confinement, source.filter.team))
			throw appError("invalidInput");
		const token = await linearToken(ctx, caller.userId, args.connectionId);
		let found: Awaited<ReturnType<typeof searchIssues>>;
		try {
			found = await searchIssues(
				token,
				source.filter,
				Date.now(),
				confinement?.teamId ?? undefined,
			);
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
	projects: v.array(
		v.object({
			id: v.string(),
			name: v.string(),
			teamIds: v.array(v.string()),
		}),
	),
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
		const confinement = linearConfinement(caller.userId);
		if (confinement && !confinement.teamId) throw appError("actionUnavailable");
		const token = await linearToken(ctx, caller.userId, connectionId);
		let found: LinearCatalog;
		try {
			found = await catalog(token, confinement?.teamId ?? undefined);
		} catch (error) {
			return providerError(error);
		}
		return confinement?.teamId ? teamCatalog(found, confinement.teamId) : found;
	},
});

/**
 * What the pickers offer the dev test identity: its test team, that team's
 * projects, states and labels, and workspace labels (any team's issue can
 * carry them). Other teams, and their projects, states and labels, are left
 * out; a project shared with other teams names only the test team.
 */
function teamCatalog(found: LinearCatalog, teamId: string): LinearCatalog {
	return {
		viewerId: found.viewerId,
		teams: found.teams.filter((team) => team.id === teamId),
		projects: found.projects
			.filter((project) => project.teamIds.includes(teamId))
			.map((project) => ({ ...project, teamIds: [teamId] })),
		labels: found.labels.filter(
			(label) => label.teamId === undefined || label.teamId === teamId,
		),
		states: found.states.filter((state) => state.teamId === teamId),
		users: found.users,
	};
}

const editFieldValidator = v.union(
	v.literal("app"),
	v.literal("priority"),
	v.literal("risk"),
	v.literal("type"),
);
type EditField = Infer<typeof editFieldValidator>;

/** The longest edit value: a project or label name as Linear has it. */
const EDIT_VALUE = 1000;

/** The open pulled row an edit writes to, with its source's rule. */
export const editTarget = internalQuery({
	args: { owner: v.string(), itemId: v.id("items") },
	returns: v.union(
		v.null(),
		v.object({
			externalId: v.string(),
			connectionId: v.id("connections"),
			sourceId: v.id("sources"),
			fields: v.optional(sourceFieldsValidator),
		}),
	),
	handler: async (ctx, { owner, itemId }) => {
		const item = await ctx.db.get(itemId);
		if (
			!item ||
			item.owner !== owner ||
			item.status !== "open" ||
			item.origin.type !== "pull"
		)
			return null;
		const source = await ctx.db.get(item.origin.sourceId);
		if (!source || source.owner !== owner) return null;
		return {
			externalId: item.origin.externalId,
			connectionId: source.connectionId,
			sourceId: source._id,
			fields: source.fields,
		};
	},
});

/**
 * Shows an edit Linear took on the row right away; the next sync confirms
 * or corrects it. A row closed meanwhile stays closed. Edits land in the
 * order Linear took them (`linearAt`, the issue's `updatedAt` after the
 * write): a response that arrives after a newer edit of the same field, or
 * after a sync that read a newer issue, is only recorded, so the row never
 * falls back to an older value (`lib/edits.ts`). Two edits
 * with the same time and different values start a sync, which reads what
 * Linear kept.
 */
export const applyEdit = internalMutation({
	args: {
		owner: v.string(),
		itemId: v.id("items"),
		field: editFieldValidator,
		value: v.string(),
		linearAt: v.number(),
		rule: v.string(),
	},
	returns: v.null(),
	handler: async (ctx, { owner, itemId, field, value, linearAt, rule }) => {
		const item = await ctx.db.get(itemId);
		if (!item || item.owner !== owner) return null;
		if (item.origin.type !== "pull") return null;
		const sourceId = item.origin.sourceId;
		const source = await ctx.db.get(sourceId);
		const ruleOf = (f: EditField) => editRule(sourceId, source?.fields, f);
		const legacy = legacyBudget();
		const history = await rowHistory(ctx, item, ruleOf, legacy, "all");
		const latest = history?.edits.get(field);
		// Every edit Linear took joins the row's order, also one that does
		// not change what it shows. A row whose order from before APP-1326
		// is still being read gets it from the audit row below: the
		// migration reads it after the older ones, so each answer lands in
		// the order Helm recorded them (APP-2124).
		if (history)
			await recordEdit(
				ctx,
				item,
				history,
				{ rule, field, value, linearAt, at: Date.now() },
				currentRules(ruleOf),
			);
		await audit(ctx, {
			owner,
			actor: "user",
			action: EDITED,
			itemId,
			detail: JSON.stringify({
				field,
				value,
				linearAt,
				rule,
			} satisfies EditDetail),
		});
		// The rest of the row's order is read in the background; the sync
		// after it shows this edit if it still counts. Also for a closed row,
		// so its order does not stay half read.
		if (!history) {
			await ctx.scheduler.runAfter(0, internal.sync.migratePullClocks, {
				owner,
				itemIds: legacy.deferred,
			});
			return null;
		}
		// A row closed meanwhile stays closed; the edit still joins its order,
		// so an older read does not reopen it (APP-1326).
		if (item.status !== "open") return null;
		// The source reads the field another way now: the next sync shows
		// what the issue means under the new rule.
		if (rule !== ruleOf(field)) return null;
		// A sync read the issue after Linear took this edit: the row already
		// shows Linear's newer state.
		if (history.syncedAt !== undefined && history.syncedAt > linearAt)
			return null;
		if (latest && latest.linearAt > linearAt) return null;
		// The same answer again (a retried write): the row showed it, and a
		// sync since may have shown a rename it holds.
		if (latest && latest.linearAt === linearAt && latest.value === value)
			return null;
		// Two edits Linear stamped alike: which came last is unknown, so
		// Helm reads the issue again instead of guessing.
		if (latest && latest.linearAt === linearAt && latest.value !== value) {
			await requestSync(ctx, owner);
			return null;
		}
		const patch: Partial<
			Pick<Doc<"items">, "app" | "appKey" | "tier" | "issue">
		> =
			field === "app"
				? { app: value, appKey: value.trim().toLowerCase() }
				: field === "risk"
					? { tier: value as Tier }
					: {
							issue: {
								...item.issue,
								...(field === "priority"
									? { priority: value as IssuePriority }
									: { type: value }),
							},
						};
		await ctx.db.patch(item._id, { ...patch, updatedAt: nextVersion(item) });
		return null;
	},
});

/**
 * Triaged "edit fields" (W3, T1): writes one field of a pulled issue to
 * Linear with the item's connection, then to the row. Priority sets
 * Linear's priority; Soort and Risico put the chosen label of the source's
 * label group on the issue; App follows how the source reads it (project
 * or label prefix; a team is not editable). Another user's row or a closed
 * one is `notFound`; a field the source does not read is
 * `actionUnavailable`; a value Linear has no project or label for is
 * `invalidInput`. A provider failure leaves the row as it was.
 */
export const editIssue = action({
	args: {
		itemId: v.id("items"),
		field: editFieldValidator,
		value: v.string(),
	},
	returns: v.null(),
	handler: async (ctx, args): Promise<null> => {
		const caller = await requireAppCaller(ctx);
		// A provider's full name: the row keeps a shortened copy, but the
		// choice offered is the name as Linear has it.
		const value = text(args.value, EDIT_VALUE);
		if (!value) throw appError("invalidInput");
		const target = await ctx.runQuery(internal.sources.editTarget, {
			owner: caller.userId,
			itemId: args.itemId,
		});
		if (!target) throw appError("notFound");
		const write = editWriter(target.fields, args.field, value);
		const confinement = linearConfinement(caller.userId);
		if (confinement && !confinement.teamId) throw appError("actionUnavailable");
		const token = await linearToken(ctx, caller.userId, target.connectionId);
		await requireIssueInTeam(confinement, token, target.externalId);
		// No lock per row: a label edit takes off every other label of its
		// group or prefix, so overlapping edits leave the one Linear took last,
		// and applyEdit keeps the row on that one whatever order the
		// responses arrive in.
		let shown: IssueEdit | null;
		try {
			shown = await write(token, target.externalId);
		} catch (error) {
			return providerError(error);
		}
		if (shown === null) throw appError("invalidInput");
		await ctx.runMutation(internal.sources.applyEdit, {
			owner: caller.userId,
			itemId: args.itemId,
			field: args.field,
			value: shown.name,
			linearAt: shown.at,
			rule: editRule(target.sourceId, target.fields, args.field),
		});
		return null;
	},
});

/**
 * For the dev test identity, refuses (`actionUnavailable`) an issue that is
 * not in its test team now, as Linear has it: not Helm's copy, since the
 * issue may have moved teams after the last sync. Others pass unread.
 */
async function requireIssueInTeam(
	confinement: Confinement,
	token: string,
	issueId: string,
): Promise<void> {
	if (!confinement) return;
	let team: string | null;
	try {
		team = await issueTeamId(token, issueId);
	} catch (error) {
		return providerError(error);
	}
	if (!confinement.teamId || team !== confinement.teamId)
		throw appError("actionUnavailable");
}

type Writer = (token: string, issueId: string) => Promise<IssueEdit | null>;

/**
 * How one field reaches Linear, checked before any request: resolves with
 * what the row shows afterwards and when Linear took it, or null when
 * Linear has no such value.
 */
function editWriter(
	fields: Fields | undefined,
	field: EditField,
	value: string,
): Writer {
	const same = (name: string) =>
		name.trim().toLowerCase() === value.toLowerCase();
	switch (field) {
		case "priority": {
			if (!(ISSUE_PRIORITIES as readonly string[]).includes(value))
				throw appError("invalidInput");
			const priority = value as IssuePriority;
			return async (token, id) => ({
				name: priority,
				at: await setIssuePriority(token, id, PRIORITY_NUMBERS[priority]),
			});
		}
		case "risk": {
			if (!(TIERS as readonly string[]).includes(value))
				throw appError("invalidInput");
			const group = fields?.risk?.labelGroup;
			if (!group) throw appError("actionUnavailable");
			return async (token, id) => {
				const edit = await setGroupLabel(
					token,
					id,
					group,
					(name) => riskTier(name) === value,
				);
				return edit ? { name: value, at: edit.at } : null;
			};
		}
		case "type": {
			const group = fields?.type?.labelGroup;
			if (!group) throw appError("actionUnavailable");
			return async (token, id) => {
				const edit = await setGroupLabel(token, id, group, same);
				return edit
					? { name: edit.name.slice(0, LIMITS.name), at: edit.at }
					: null;
			};
		}
		case "app": {
			const app = fields?.app;
			const from = app?.from ?? "project";
			// Moving teams changes the issue's key and states: not an edit.
			if (from === "team") throw appError("actionUnavailable");
			if (from === "project")
				return async (token, id) => {
					const edit = await setIssueProject(token, id, value);
					return edit
						? { name: edit.name.slice(0, LIMITS.app), at: edit.at }
						: null;
				};
			const prefix = app?.prefix?.trim();
			if (!prefix) throw appError("actionUnavailable");
			return async (token, id) => {
				const edit = await setPrefixLabel(token, id, prefix, same);
				const app = edit && prefixLabelApp(edit.name, prefix);
				return edit && app
					? { name: app.slice(0, LIMITS.app), at: edit.at }
					: null;
			};
		}
	}
}
