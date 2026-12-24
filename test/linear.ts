// A fake Linear API for Convex tests: issue sources (APP-1096) and the
// issue route actions that write back to Linear.
import { vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { encryptSecret } from "../convex/lib/crypto";
import type { LinearIssue } from "../convex/lib/linear";
import { ERIC, type T } from "./helm";

export const NOW = Date.UTC(2026, 11, 4, 12);
export const HOUR = 3_600_000;

/** The OAuth client env a Linear connection's token refresh reads. */
export function setupLinearEnv() {
	process.env.LINEAR_OAUTH_CLIENT_ID = "client";
	process.env.LINEAR_OAUTH_CLIENT_SECRET = "secret";
}

export function clearLinearEnv() {
	delete process.env.LINEAR_OAUTH_CLIENT_ID;
	delete process.env.LINEAR_OAUTH_CLIENT_SECRET;
}

export function issue(
	n: number,
	overrides: Partial<LinearIssue> = {},
): LinearIssue {
	return {
		id: `uuid-${n}`,
		identifier: `ENG-${n}`,
		title: `Issue ${n}`,
		url: `https://linear.app/acme/issue/ENG-${n}`,
		createdAt: new Date(NOW - (100 - n) * HOUR).toISOString(),
		updatedAt: new Date(NOW - HOUR).toISOString(),
		priority: 2,
		estimate: null,
		state: { name: "Triage", type: "triage" },
		project: { id: "p1", name: "Gather" },
		team: { id: "t1", key: "ENG", name: "Engineering" },
		assignee: null,
		labels: { nodes: [] },
		...overrides,
	};
}

export type Linear = {
	/** Issues per GraphQL filter, keyed by the filter's JSON. */
	answer: (filter: unknown) => LinearIssue[] | "fail";
	status?: number;
	/**
	 * Linear's rate limit (APP-1197): GraphQL requests answer RATELIMITED
	 * with this HTTP status (429, or 400) and headers, after `after` more
	 * requests went through.
	 */
	rateLimit?: {
		status: number;
		headers?: Record<string, string>;
		after?: number;
	};
	/** Ids per page of the counting query (Linear's is 250). */
	pageSize?: number;
	/** What the token endpoint answers; a fresh pair when unset. */
	tokenError?: { status: number; error: string };
	/** Runs before the token endpoint answers: another run's refresh. */
	beforeToken?: () => Promise<void>;
	/**
	 * GraphQL requests still to lose on the way back: Linear handles each
	 * one, then the answer never arrives (a timeout).
	 */
	dropAnswers?: number;
	/** Answers to the comment-by-id check still to lose, after `dropAnswers`. */
	dropLookups?: number;
	/** Comments Linear holds, by comment id. */
	comments: Map<string, { issueId: string; body: string }>;
	/**
	 * The team an issue (by id or key) is in now, for the team read before a
	 * confined write; else the team of the issue as a sync last read it.
	 */
	issueTeams: Map<string, string | null>;
	/** What the catalog query answers; Linear refuses it when unset. */
	catalog?: {
		teams: { id: string; key: string; name: string }[];
		projects: { id: string; name: string; teams: string[] }[];
		labels: { id: string; name: string; team: string | null }[];
		states: { id: string; name: string; team: string }[];
	};
	calls: { query: string; variables: Record<string, unknown>; auth: string }[];
	tokenCalls: URLSearchParams[];
};

/** A fake Linear: GraphQL issues by filter, comments, labels and the token endpoint. */
export function stubLinear(answer: Linear["answer"] = () => []): Linear {
	const linear: Linear = {
		answer,
		comments: new Map(),
		issueTeams: new Map(),
		calls: [],
		tokenCalls: [],
	};
	const seen = new Map<string, LinearIssue>();
	const notFound = () =>
		Response.json({
			errors: [
				{
					message: "Entity not found: Issue",
					extensions: { code: "INVALID_INPUT", type: "invalid input" },
				},
			],
		});
	const graphql = (query: string, variables: Record<string, unknown>) => {
		const currentIssue = () => {
			const id = String(variables.id);
			const one = [...seen.values()].find(
				(i) => i.id === id || i.identifier === id,
			);
			const team = linear.issueTeams.has(id)
				? linear.issueTeams.get(id)
				: one
					? (one.team?.id ?? null)
					: undefined;
			return team === undefined
				? undefined
				: { id, team: team === null ? null : { id: team } };
		};
		if (query.includes("IssueTeam")) {
			const issue = currentIssue();
			return issue ? Response.json({ data: { issue } }) : notFound();
		}
		if (query.includes("query Catalog")) {
			const c = linear.catalog;
			if (!c) return Response.json({ errors: [{ message: "unknown" }] });
			const states = (rows: typeof c.states) => ({
				nodes: rows.slice(0, 250).map((st) => ({
					id: st.id,
					name: st.name,
					type: "triage",
					team: { id: st.team },
				})),
			});
			const none = { hasNextPage: false, endCursor: null };
			return Response.json({
				data: {
					viewer: { id: "viewer" },
					teams: { nodes: c.teams },
					projects: {
						nodes: c.projects.map((p) => ({
							id: p.id,
							name: p.name,
							teams: { nodes: p.teams.map((id) => ({ id })), pageInfo: none },
						})),
						pageInfo: none,
					},
					issueLabels: {
						nodes: c.labels.map((l) => ({
							id: l.id,
							name: l.name,
							color: "#000000",
							isGroup: false,
							parent: null,
							team: l.team ? { id: l.team } : null,
						})),
						pageInfo: none,
					},
					workflowStates: query.includes("workflowStates(")
						? states(c.states)
						: undefined,
					team:
						query.includes("members(") && variables.teamId === c.teams[0]?.id
							? {
									states: query.includes("states(")
										? states(
												c.states.filter((st) => st.team === variables.teamId),
											)
										: undefined,
									members: {
										nodes: [{ id: "member", name: "Test", active: true }],
									},
								}
							: null,
					users: { nodes: [{ id: "viewer", name: "Eric", active: true }] },
				},
			});
		}
		if (query.includes("SourceIds")) {
			const all = linear.answer(variables.filter);
			if (all === "fail") return new Response("no", { status: 500 });
			for (const one of all) seen.set(one.id, one);
			const start = Number(variables.after ?? 0);
			const size = linear.pageSize ?? 250;
			const more = start + size < all.length;
			return Response.json({
				data: {
					issues: {
						nodes: all
							.slice(start, start + size)
							.map(({ id, createdAt }) => ({ id, createdAt })),
						pageInfo: {
							hasNextPage: more,
							endCursor: more ? String(start + size) : null,
						},
					},
				},
			});
		}
		if (query.includes("SourceIssues"))
			return Response.json({
				data: {
					issues: {
						nodes: (variables.ids as string[]).flatMap((id) => {
							const one = seen.get(id);
							return one ? [one] : [];
						}),
					},
				},
			});
		if (query.includes("commentCreate")) {
			const input = variables.input as {
				id?: string;
				issueId: string;
				body: string;
			};
			if (
				input.id !== undefined &&
				!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
					input.id,
				)
			)
				return Response.json({
					errors: [
						{
							message: "id must be a UUID v4",
							extensions: { code: "INVALID_INPUT", type: "invalid input" },
						},
					],
				});
			const id = input.id ?? `c${linear.comments.size + 1}`;
			const known = [...seen.values()].some(
				(one) => one.id === input.issueId || one.identifier === input.issueId,
			);
			if (!known)
				return Response.json({
					errors: [
						{
							message: "Entity not found: Issue",
							extensions: { code: "INVALID_INPUT", type: "invalid input" },
						},
					],
				});
			if (linear.comments.has(id))
				return Response.json({
					errors: [
						{
							message: "Entity with this id already exists",
							extensions: { code: "INVALID_INPUT", type: "invalid input" },
						},
					],
				});
			linear.comments.set(id, { issueId: input.issueId, body: input.body });
			return Response.json({
				data: { commentCreate: { success: true, comment: { id } } },
			});
		}
		if (query.includes("CommentById")) {
			const comment = linear.comments.get(String(variables.id));
			if (!comment)
				return Response.json({
					errors: [
						{
							message: "Entity not found: Comment",
							extensions: { code: "INVALID_INPUT", type: "invalid input" },
						},
					],
				});
			const one = seen.get(comment.issueId);
			return Response.json({
				data: {
					comment: {
						id: variables.id,
						issue: {
							id: one?.id ?? comment.issueId,
							identifier: one?.identifier ?? comment.issueId,
						},
					},
				},
			});
		}
		if (query.includes("issueLabels(first: 50"))
			return Response.json({
				data: {
					issue: currentIssue() ?? { id: variables.id, team: { id: "t1" } },
					issueLabels: {
						nodes: [{ id: "l-ok", isGroup: false, team: null }],
					},
				},
			});
		if (query.includes("issueAddLabel"))
			return Response.json({ data: { issueAddLabel: { success: true } } });
		return Response.json({ errors: [{ message: "unknown" }] });
	};
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit) => {
			if (String(url) === "https://api.linear.app/oauth/token") {
				const body = new URLSearchParams(String(init.body));
				linear.tokenCalls.push(body);
				await linear.beforeToken?.();
				if (linear.tokenError)
					return Response.json(
						{ error: linear.tokenError.error },
						{ status: linear.tokenError.status },
					);
				return Response.json({
					access_token: "fresh-token",
					refresh_token: "fresh-refresh",
					expires_in: 86_400,
				});
			}
			const { query, variables } = JSON.parse(String(init.body));
			const headers = init.headers as Record<string, string>;
			linear.calls.push({
				query,
				variables,
				auth: headers.Authorization ?? "",
			});
			if (linear.status) return new Response("no", { status: linear.status });
			const limit = linear.rateLimit;
			if (limit && (limit.after ?? 0) > 0) limit.after = (limit.after ?? 0) - 1;
			else if (limit)
				return Response.json(
					{
						errors: [
							{
								message: "Rate limit exceeded",
								extensions: { code: "RATELIMITED" },
							},
						],
					},
					{ status: limit.status, headers: limit.headers },
				);
			const response = graphql(query, variables);
			if (linear.dropAnswers) {
				linear.dropAnswers--;
				throw new DOMException("The operation timed out.", "TimeoutError");
			}
			if (linear.dropLookups && query.includes("CommentById")) {
				linear.dropLookups--;
				throw new DOMException("The operation timed out.", "TimeoutError");
			}
			return response;
		}),
	);
	return linear;
}

export async function connectLinear(
	t: T,
	owner = ERIC.subject,
	expiresAt = NOW + 24 * HOUR,
): Promise<Id<"connections">> {
	const [connection] = await t.mutation(internal.connections.upsertOAuth, {
		owner,
		provider: "linear",
		kinds: ["issues"],
		account: "acme",
		scopes: ["read", "write"],
		secretCipher: await encryptSecret("stored-token"),
		refreshCipher: await encryptSecret("stored-refresh"),
		tokenExpiresAt: expiresAt,
	});
	if (!connection) throw new Error("no connection");
	return connection.id;
}

export async function settle(t: T) {
	await t.finishAllScheduledFunctions(vi.runAllTimers);
}

export async function openRows(t: T) {
	const rows = await t.withIdentity(ERIC).query(api.items.listOpen, {});
	return rows.filter((row) => row.origin.type === "pull");
}
