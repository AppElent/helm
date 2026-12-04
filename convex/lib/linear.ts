/**
 * Linear's GraphQL API for issue sources and issue route actions
 * (APP-1096). Actions only: every call is a network request with the
 * connection's OAuth token. Nothing here knows a team, label or workflow;
 * the rule comes from the user's source.
 */
import {
	SOURCE_MAX_ISSUES,
	type SourceFilter,
	STATE_TYPE_PREFIX,
} from "@helm/core/sources";

const ENDPOINT = "https://api.linear.app/graphql";
const TIMEOUT_MS = 15_000;
/** Linear's largest page. */
const PAGE = 250;
/** Pages read per source before counting stops: enough to sort oldest first. */
const MAX_PAGES = 8;

/** Why a provider call failed, in the terms the UI words for the user. */
export type ProviderFailure = "unreachable" | "revoked" | "invalidRule";

export class ProviderError extends Error {
	constructor(
		readonly failure: ProviderFailure,
		message?: string,
	) {
		super(message ?? failure);
		this.name = "ProviderError";
	}
}

type GraphQLResponse<T> = {
	data?: T;
	errors?: { message?: string; extensions?: { code?: string } }[];
};

export async function linearRequest<T>(
	token: string,
	query: string,
	variables: Record<string, unknown> = {},
): Promise<T> {
	let response: Response;
	try {
		response = await fetch(ENDPOINT, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ query, variables }),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch {
		throw new ProviderError("unreachable");
	}
	if (response.status === 401 || response.status === 403)
		throw new ProviderError("revoked");
	const body = (await response.json().catch(() => ({}))) as GraphQLResponse<T>;
	const codes = (body.errors ?? []).map((e) => e.extensions?.code ?? "");
	if (
		codes.some(
			(code) => code === "AUTHENTICATION_ERROR" || code === "FORBIDDEN",
		)
	)
		throw new ProviderError("revoked");
	if (
		codes.some(
			(code) =>
				code === "INVALID_INPUT" || code === "GRAPHQL_VALIDATION_FAILED",
		)
	)
		throw new ProviderError("invalidRule");
	if (!response.ok || !body.data) throw new ProviderError("unreachable");
	return body.data;
}

/** One issue as a source reads it. */
export type LinearIssue = {
	id: string;
	identifier: string;
	title: string;
	url: string;
	createdAt: string;
	updatedAt: string;
	/** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
	priority: number;
	estimate: number | null;
	state: { name: string; type: string } | null;
	project: { id: string; name: string } | null;
	team: { id: string; key: string; name: string } | null;
	assignee: { id: string } | null;
	labels: {
		nodes: {
			id: string;
			name: string;
			parent: { id: string; name: string } | null;
		}[];
	};
};

const ISSUE_FIELDS = `
	id identifier title url createdAt updatedAt priority estimate
	state { name type }
	project { id name }
	team { id key name }
	assignee { id }
	labels(first: 50) { nodes { id name parent { id name } } }
`;

const HOUR = 60 * 60 * 1000;

/**
 * The source's rule as a Linear `IssueFilter`. Every set field must match;
 * no states means every state except completed and canceled.
 */
export function linearIssueFilter(
	filter: SourceFilter,
	now: number,
): Record<string, unknown> {
	const and: Record<string, unknown>[] = [];
	if (filter.team) and.push({ team: { id: { eq: filter.team } } });
	if (filter.project) and.push({ project: { id: { eq: filter.project } } });
	if (filter.labels?.length)
		and.push({ labels: { some: { id: { in: filter.labels } } } });
	if (filter.excludeLabels?.length)
		and.push({ labels: { every: { id: { nin: filter.excludeLabels } } } });
	const states = filter.states ?? [];
	if (states.length) {
		const types = states
			.filter((s) => s.startsWith(STATE_TYPE_PREFIX))
			.map((s) => s.slice(STATE_TYPE_PREFIX.length));
		const ids = states.filter((s) => !s.startsWith(STATE_TYPE_PREFIX));
		const either: Record<string, unknown>[] = [];
		if (types.length) either.push({ state: { type: { in: types } } });
		if (ids.length) either.push({ state: { id: { in: ids } } });
		and.push(either.length === 1 && either[0] ? either[0] : { or: either });
	} else {
		and.push({ state: { type: { nin: ["completed", "canceled"] } } });
	}
	if (filter.assignee === "me") and.push({ assignee: { isMe: { eq: true } } });
	else if (filter.assignee === "none") and.push({ assignee: { null: true } });
	else if (filter.assignee)
		and.push({ assignee: { id: { eq: filter.assignee } } });
	if (filter.age) {
		const at = new Date(now - filter.age.hours * HOUR).toISOString();
		const field = filter.age.field === "created" ? "createdAt" : "updatedAt";
		and.push({
			[field]: filter.age.op === "olderThan" ? { lt: at } : { gte: at },
		});
	}
	return { and };
}

/**
 * The issues that match, oldest `createdAt` first, at most 200, and how
 * many matched in all (counting stops after eight pages).
 */
export async function searchIssues(
	token: string,
	filter: SourceFilter,
	now: number,
): Promise<{ issues: LinearIssue[]; total: number }> {
	const all: LinearIssue[] = [];
	let after: string | null = null;
	for (let page = 0; page < MAX_PAGES; page++) {
		const data: {
			issues: {
				nodes: LinearIssue[];
				pageInfo: { hasNextPage: boolean; endCursor: string | null };
			};
		} = await linearRequest(
			token,
			`query Source($filter: IssueFilter, $after: String) {
				issues(filter: $filter, first: ${PAGE}, after: $after, orderBy: createdAt) {
					nodes { ${ISSUE_FIELDS} }
					pageInfo { hasNextPage endCursor }
				}
			}`,
			{ filter: linearIssueFilter(filter, now), after },
		);
		all.push(...data.issues.nodes);
		if (!data.issues.pageInfo.hasNextPage || !data.issues.pageInfo.endCursor)
			break;
		after = data.issues.pageInfo.endCursor;
	}
	const sorted = all.sort(
		(a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
	);
	return { issues: sorted.slice(0, SOURCE_MAX_ISSUES), total: sorted.length };
}

/** What the source form's pickers offer: the workspace as the token sees it. */
export type LinearCatalog = {
	viewerId: string;
	teams: { id: string; key: string; name: string }[];
	projects: { id: string; name: string }[];
	labels: {
		id: string;
		name: string;
		color: string;
		isGroup: boolean;
		parentId?: string;
		teamId?: string;
	}[];
	states: { id: string; name: string; type: string; teamId: string }[];
	users: { id: string; name: string }[];
};

export async function catalog(token: string): Promise<LinearCatalog> {
	type Node<T> = { nodes: T[] };
	const data = await linearRequest<{
		viewer: { id: string };
		teams: Node<{ id: string; key: string; name: string }>;
		projects: Node<{ id: string; name: string }>;
		issueLabels: Node<{
			id: string;
			name: string;
			color: string;
			isGroup: boolean;
			parent: { id: string } | null;
			team: { id: string } | null;
		}>;
		workflowStates: Node<{
			id: string;
			name: string;
			type: string;
			team: { id: string };
		}>;
		users: Node<{ id: string; name: string; active: boolean }>;
	}>(
		token,
		`query Catalog {
			viewer { id }
			teams(first: 100) { nodes { id key name } }
			projects(first: 250) { nodes { id name } }
			issueLabels(first: 250) { nodes { id name color isGroup parent { id } team { id } } }
			workflowStates(first: 250) { nodes { id name type team { id } } }
			users(first: 250) { nodes { id name active } }
		}`,
	);
	return {
		viewerId: data.viewer.id,
		teams: data.teams.nodes,
		projects: data.projects.nodes,
		labels: data.issueLabels.nodes.map((label) => ({
			id: label.id,
			name: label.name,
			color: label.color,
			isGroup: label.isGroup,
			parentId: label.parent?.id,
			teamId: label.team?.id,
		})),
		states: data.workflowStates.nodes.map((state) => ({
			id: state.id,
			name: state.name,
			type: state.type,
			teamId: state.team.id,
		})),
		users: data.users.nodes
			.filter((user) => user.active)
			.map(({ id, name }) => ({ id, name })),
	};
}

/** Route action `issue.comment`: a comment on the issue, by id or key. */
export async function commentOnIssue(
	token: string,
	issueId: string,
	body: string,
): Promise<string> {
	const data = await linearRequest<{
		commentCreate: { success: boolean; comment: { id: string } | null };
	}>(
		token,
		`mutation Comment($input: CommentCreateInput!) {
			commentCreate(input: $input) { success comment { id } }
		}`,
		{ input: { issueId, body } },
	);
	if (!data.commentCreate.success || !data.commentCreate.comment)
		throw new ProviderError("unreachable");
	return data.commentCreate.comment.id;
}

/**
 * Route action `issue.label`: adds the label with this name, a workspace
 * label or one of the issue's team, matched without case.
 */
export async function addLabelToIssue(
	token: string,
	issueId: string,
	labelName: string,
): Promise<"added" | "missing"> {
	const found = await linearRequest<{
		issue: { id: string; team: { id: string } | null } | null;
		issueLabels: {
			nodes: { id: string; isGroup: boolean; team: { id: string } | null }[];
		};
	}>(
		token,
		`query Label($id: String!, $name: String!) {
			issue(id: $id) { id team { id } }
			issueLabels(first: 50, filter: { name: { eqIgnoreCase: $name } }) {
				nodes { id isGroup team { id } }
			}
		}`,
		{ id: issueId, name: labelName },
	);
	if (!found.issue) throw new ProviderError("invalidRule");
	const teamId = found.issue.team?.id;
	const label = found.issueLabels.nodes.find(
		(l) => !l.isGroup && (!l.team || l.team.id === teamId),
	);
	if (!label) return "missing";
	const data = await linearRequest<{ issueAddLabel: { success: boolean } }>(
		token,
		`mutation AddLabel($id: String!, $labelId: String!) {
			issueAddLabel(id: $id, labelId: $labelId) { success }
		}`,
		{ id: found.issue.id, labelId: label.id },
	);
	if (!data.issueAddLabel.success) throw new ProviderError("unreachable");
	return "added";
}
