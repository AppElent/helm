/**
 * The short preview of a Linear issue or GitHub PR ref (APP-1944), read with
 * the caller's own issues connection for that provider. `null` means Helm
 * cannot read it (no working connection, another workspace, no access, the
 * provider unreachable): the app then opens the link directly. Nothing is
 * stored; the apps cache previews per session.
 */
import { LIMITS } from "@helm/core/model";
import {
	checksSummary,
	type PreviewTarget,
	type PrPreview,
	previewTarget,
	prState,
	type RefPreview,
	reviewSummary,
} from "@helm/core/ref-preview";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { type ActionCtx, action, internalQuery } from "./_generated/server";
import { requireAppCaller } from "./lib/auth";
import { linearConfinement, teamAllowed } from "./lib/confine";
import { linearRequest } from "./lib/linear";
import { issuesToken } from "./lib/tokens";

const TIMEOUT_MS = 8_000;
/** GitHub's largest page; a preview reads one page only. */
const PAGE = 100;

const previewValidator = v.union(
	v.object({
		kind: v.literal("issue"),
		url: v.string(),
		key: v.string(),
		title: v.string(),
		state: v.optional(v.string()),
		stateType: v.optional(v.string()),
		assignee: v.optional(v.string()),
		project: v.optional(v.string()),
		priority: v.number(),
	}),
	v.object({
		kind: v.literal("pr"),
		url: v.string(),
		repo: v.string(),
		number: v.number(),
		title: v.string(),
		state: v.union(
			v.literal("open"),
			v.literal("draft"),
			v.literal("merged"),
			v.literal("closed"),
		),
		checks: v.optional(
			v.union(v.literal("passing"), v.literal("failing"), v.literal("running")),
		),
		review: v.optional(
			v.union(
				v.literal("approved"),
				v.literal("changesRequested"),
				v.literal("pending"),
			),
		),
		headSha: v.string(),
	}),
);

/** The owner's working issues connections for a provider, best match first. */
export const previewConnections = internalQuery({
	args: { owner: v.string(), provider: v.string(), account: v.string() },
	handler: async (ctx, { owner, provider, account }) => {
		const rows = await ctx.db
			.query("connections")
			.withIndex("by_owner_kind", (q) =>
				q.eq("owner", owner).eq("kind", "issues"),
			)
			.collect();
		return rows
			.filter((row) => row.provider === provider && row.status === "active")
			.sort(
				(a, b) =>
					Number(b.account?.toLowerCase() === account) -
					Number(a.account?.toLowerCase() === account),
			)
			.map((row) => row._id);
	},
});

export const get = action({
	args: { kind: v.string(), url: v.string() },
	returns: v.union(previewValidator, v.null()),
	handler: async (ctx, { kind, url }): Promise<RefPreview | null> => {
		const caller = await requireAppCaller(ctx);
		if (url.length > LIMITS.url) return null;
		const target = previewTarget({ kind, url });
		if (!target) return null;
		const account =
			target.provider === "linear"
				? target.workspace.toLowerCase()
				: target.owner.toLowerCase();
		const ids: Id<"connections">[] = await ctx.runQuery(
			internal.refPreviews.previewConnections,
			{ owner: caller.userId, provider: target.provider, account },
		);
		for (const id of ids) {
			const preview = await readWith(ctx, caller.userId, id, target).catch(
				() => null,
			);
			if (preview) return preview;
		}
		return null;
	},
});

async function readWith(
	ctx: ActionCtx,
	owner: string,
	connectionId: Id<"connections">,
	target: PreviewTarget,
): Promise<RefPreview | null> {
	const { token } = await issuesToken(ctx, owner, connectionId);
	return target.provider === "linear"
		? linearIssue(token, target, linearConfinement(owner))
		: githubPr(token, target);
}

type LinearIssueRow = {
	identifier: string;
	title: string;
	url: string;
	priority: number;
	state: { name: string; type: string } | null;
	assignee: { name: string } | null;
	project: { name: string } | null;
	team: { id: string } | null;
};

/** The workspace slug of a linear.app issue URL. */
function linearWorkspace(url: string): string | undefined {
	return /^https:\/\/linear\.app\/([^/]+)\//.exec(url)?.[1]?.toLowerCase();
}

async function linearIssue(
	token: string,
	target: Extract<PreviewTarget, { provider: "linear" }>,
	confinement: ReturnType<typeof linearConfinement>,
): Promise<RefPreview | null> {
	const data = await linearRequest<{ issue: LinearIssueRow | null }>(
		token,
		`query Preview($id: String!) {
			issue(id: $id) {
				identifier title url priority
				state { name type }
				assignee { name }
				project { name }
				team { id }
			}
		}`,
		{ id: target.key },
	);
	const issue = data.issue;
	if (!issue) return null;
	// `issue(id: KEY)` resolves in the token's own workspace: a link to
	// another workspace with the same key must not show this one's issue.
	if (linearWorkspace(issue.url) !== target.workspace.toLowerCase())
		return null;
	// The dev test identity sees only its test team (convex/lib/confine.ts).
	if (!teamAllowed(confinement, issue.team?.id)) return null;
	return {
		kind: "issue",
		url: issue.url,
		key: issue.identifier,
		title: issue.title,
		state: issue.state?.name,
		stateType: issue.state?.type,
		assignee: issue.assignee?.name,
		project: issue.project?.name,
		priority: issue.priority,
	};
}

async function github<T>(token: string, path: string): Promise<T | null> {
	const response = await fetch(`https://api.github.com${path}`, {
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: "application/vnd.github+json",
			"User-Agent": "Helm",
		},
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (!response.ok) return null;
	return (await response.json()) as T;
}

async function githubPr(
	token: string,
	target: Extract<PreviewTarget, { provider: "github" }>,
): Promise<RefPreview | null> {
	const base = `/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`;
	const pr = await github<{
		html_url: string;
		title: string;
		state: string;
		draft?: boolean;
		merged?: boolean;
		head: { sha: string };
		base: { repo: { full_name: string } };
	}>(token, `${base}/pulls/${target.number}`);
	if (!pr) return null;
	const [runs, statuses, reviews] = await Promise.all([
		github<{
			total_count: number;
			check_runs: { status: string; conclusion: string | null }[];
		}>(
			token,
			`${base}/commits/${pr.head.sha}/check-runs?per_page=${PAGE}`,
		).catch(() => null),
		// Commit statuses: CI that reports through the older status API.
		github<{ total_count: number; statuses: { state: string }[] }>(
			token,
			`${base}/commits/${pr.head.sha}/status?per_page=${PAGE}`,
		).catch(() => null),
		github<{ user: { login: string } | null; state: string }[]>(
			token,
			`${base}/pulls/${target.number}/reviews?per_page=${PAGE}`,
		).catch(() => null),
	]);
	return {
		kind: "pr",
		url: pr.html_url,
		repo: pr.base.repo.full_name,
		number: target.number,
		title: pr.title,
		state: prState(pr),
		checks: runs && statuses ? completeChecks(runs, statuses) : undefined,
		// A full page may hide a later change request: say nothing then.
		review:
			reviews && reviews.length < PAGE
				? reviewSummary(
						reviews.map((r) => ({ user: r.user?.login ?? "", state: r.state })),
					)
				: undefined,
		headSha: pr.head.sha,
	};
}

/**
 * The checks summary over check runs and commit statuses, or nothing when
 * only part of them came back and none of those failed: a later one could
 * still fail.
 */
function completeChecks(
	runs: {
		total_count: number;
		check_runs: { status: string; conclusion: string | null }[];
	},
	statuses: { total_count: number; statuses: { state: string }[] },
): PrPreview["checks"] {
	const all = [
		...runs.check_runs,
		...statuses.statuses.map((status) =>
			status.state === "pending"
				? { status: "in_progress", conclusion: null }
				: {
						status: "completed",
						conclusion: status.state === "success" ? "success" : "failure",
					},
		),
	];
	const summary = checksSummary(all);
	const complete =
		runs.total_count <= runs.check_runs.length &&
		statuses.total_count <= statuses.statuses.length;
	return summary === "failing" || complete ? summary : undefined;
}
