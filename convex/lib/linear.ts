/**
 * Linear's GraphQL API for issue sources and issue route actions
 * (APP-1096), and Triaged's field edits (APP-1198). Actions only: every call is a network request with the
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
/**
 * Linear rejects a query above 10,000 complexity points: 0.1 per property,
 * 1 per object, and a connection multiplies its children by `first`.
 * Matches are counted with ids only (250 × 1.3 ≈ 330 points a page), and
 * only the oldest {@link SOURCE_MAX_ISSUES} are read in full
 * ({@link DETAIL_PAGE} × ~55 ≈ 2,750 points a page).
 */
const ID_PAGE = 250;
/** Id pages read per source before counting stops: 2,000 matches. */
const MAX_ID_PAGES = 8;
/** Issues per detail page; see {@link ISSUE_FIELDS} for the cost of one. */
const DETAIL_PAGE = 50;
/** Labels read per issue. */
const ISSUE_LABELS = 20;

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
	// Only a dead token is "revoked": a 403 or FORBIDDEN on one query means
	// the rule asks for something this user may not see.
	if (response.status === 401) throw new ProviderError("revoked");
	if (response.status === 403) throw new ProviderError("invalidRule");
	const body = (await response.json().catch(() => ({}))) as GraphQLResponse<T>;
	const codes = (body.errors ?? []).map((e) => e.extensions?.code ?? "");
	if (codes.some((code) => code === "AUTHENTICATION_ERROR"))
		throw new ProviderError("revoked");
	if (
		codes.some(
			(code) =>
				code === "INVALID_INPUT" ||
				code === "GRAPHQL_VALIDATION_FAILED" ||
				code === "FORBIDDEN",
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
	labels(first: ${ISSUE_LABELS}) { nodes { id name parent { id name } } }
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
 * many matched in all (counting stops at 2,000). Two steps keep every
 * query under Linear's complexity limit: ids and dates of every match
 * first, then the oldest 200 in full.
 */
export async function searchIssues(
	token: string,
	filter: SourceFilter,
	now: number,
): Promise<{ issues: LinearIssue[]; total: number }> {
	const ids: { id: string; createdAt: string }[] = [];
	let after: string | null = null;
	for (let page = 0; page < MAX_ID_PAGES; page++) {
		const data: {
			issues: {
				nodes: { id: string; createdAt: string }[];
				pageInfo: { hasNextPage: boolean; endCursor: string | null };
			};
		} = await linearRequest(
			token,
			`query SourceIds($filter: IssueFilter, $after: String) {
				issues(filter: $filter, first: ${ID_PAGE}, after: $after) {
					nodes { id createdAt }
					pageInfo { hasNextPage endCursor }
				}
			}`,
			{ filter: linearIssueFilter(filter, now), after },
		);
		ids.push(...data.issues.nodes);
		if (!data.issues.pageInfo.hasNextPage || !data.issues.pageInfo.endCursor)
			break;
		after = data.issues.pageInfo.endCursor;
	}
	const oldest = ids
		.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
		.slice(0, SOURCE_MAX_ISSUES)
		.map((issue) => issue.id);
	const issues: LinearIssue[] = [];
	for (let start = 0; start < oldest.length; start += DETAIL_PAGE) {
		const chunk = oldest.slice(start, start + DETAIL_PAGE);
		const data: { issues: { nodes: LinearIssue[] } } = await linearRequest(
			token,
			`query SourceIssues($ids: [ID!]) {
				issues(filter: { id: { in: $ids } }, first: ${DETAIL_PAGE}) {
					nodes { ${ISSUE_FIELDS} }
				}
			}`,
			{ ids: chunk },
		);
		issues.push(...data.issues.nodes);
	}
	issues.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
	return { issues, total: ids.length };
}

/** The page sizes, for the test that keeps each query under the limit. */
export const QUERY_LIMITS = { ID_PAGE, DETAIL_PAGE, ISSUE_LABELS } as const;

/** What the source form's pickers offer: the workspace as the token sees it. */
export type LinearCatalog = {
	viewerId: string;
	teams: { id: string; key: string; name: string }[];
	/** The teams the project works in: Triaged's App edit offers a team's own. */
	projects: { id: string; name: string; teamIds: string[] }[];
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

/**
 * Teams read per project in the catalog: 250 projects × 10 × 1.1 ≈ 2,750
 * points, which keeps the catalog near half of Linear's limit.
 */
const PROJECT_TEAMS = 10;

export async function catalog(token: string): Promise<LinearCatalog> {
	type Node<T> = { nodes: T[] };
	const data = await linearRequest<{
		viewer: { id: string };
		teams: Node<{ id: string; key: string; name: string }>;
		projects: Node<{ id: string; name: string; teams: Node<{ id: string }> }>;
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
			projects(first: 250) { nodes { id name teams(first: ${PROJECT_TEAMS}) { nodes { id } } } }
			issueLabels(first: 250) { nodes { id name color isGroup parent { id } team { id } } }
			workflowStates(first: 250) { nodes { id name type team { id } } }
			users(first: 250) { nodes { id name active } }
		}`,
	);
	return {
		viewerId: data.viewer.id,
		teams: data.teams.nodes,
		projects: data.projects.nodes.map((project) => ({
			id: project.id,
			name: project.name,
			teamIds: project.teams.nodes.map((team) => team.id),
		})),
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

/**
 * Triaged "edit fields" (APP-1198): one `issueUpdate`. Labels change with
 * `addedLabelIds`/`removedLabelIds`, so the issue's other labels stay.
 */
async function updateIssue(
	token: string,
	id: string,
	input: Record<string, unknown>,
): Promise<void> {
	const data = await linearRequest<{ issueUpdate: { success: boolean } }>(
		token,
		`mutation IssueUpdate($id: String!, $input: IssueUpdateInput!) {
			issueUpdate(id: $id, input: $input) { success }
		}`,
		{ id, input },
	);
	if (!data.issueUpdate.success) throw new ProviderError("unreachable");
}

/** Sets Linear's priority: 1 urgent, 2 high, 3 medium, 4 low. */
export async function setIssuePriority(
	token: string,
	issueId: string,
	priority: number,
): Promise<void> {
	await updateIssue(token, issueId, { priority });
}

/** Labels read per issue for an edit: more than a sync reads, so none is missed. */
const EDIT_LABELS = 50;

/** Labels added and removed; nothing to remove sends no empty list. */
function labelChange(add: string, remove: string[]) {
	return remove.length
		? { addedLabelIds: [add], removedLabelIds: remove }
		: { addedLabelIds: [add] };
}

/**
 * Soort or Risico: puts the first label of `groupId` that `pick` accepts on
 * the issue and takes off every other label of that group, also ones the
 * issue does not carry yet. Two edits that overlap then still leave one
 * label of the group: the one Linear took last. Resolves with the label's
 * name, or null when the group has no such label.
 */
export async function setGroupLabel(
	token: string,
	issueId: string,
	groupId: string,
	pick: (name: string) => boolean,
): Promise<string | null> {
	const found = await linearRequest<{
		issue: {
			id: string;
			labels: { nodes: { id: string; parent: { id: string } | null }[] };
		} | null;
		issueLabel: { children: { nodes: { id: string; name: string }[] } } | null;
	}>(
		token,
		`query GroupLabels($id: String!, $group: String!) {
			issue(id: $id) { id labels(first: ${EDIT_LABELS}) { nodes { id parent { id } } } }
			issueLabel(id: $group) { children(first: 100) { nodes { id name } } }
		}`,
		{ id: issueId, group: groupId },
	);
	if (!found.issue || !found.issueLabel) throw new ProviderError("invalidRule");
	const label = found.issueLabel.children.nodes.find((l) => pick(l.name));
	if (!label) return null;
	const others = new Set([
		...found.issueLabel.children.nodes.map((l) => l.id),
		...found.issue.labels.nodes
			.filter((l) => l.parent?.id === groupId)
			.map((l) => l.id),
	]);
	others.delete(label.id);
	await updateIssue(token, found.issue.id, labelChange(label.id, [...others]));
	return label.name;
}

/**
 * App from a label prefix: puts the label `{prefix}{app}` (`pick` gets what
 * follows the prefix) on the issue and takes off every other prefix label
 * the issue's team can carry, so overlapping edits leave one, as with
 * {@link setGroupLabel}. Resolves with the label's name, or null when no
 * such label exists.
 */
export async function setPrefixLabel(
	token: string,
	issueId: string,
	prefix: string,
	pick: (rest: string) => boolean,
): Promise<string | null> {
	const lower = prefix.trim().toLowerCase();
	const found = await linearRequest<{
		issue: {
			id: string;
			team: { id: string } | null;
			labels: { nodes: { id: string; name: string }[] };
		} | null;
		issueLabels: {
			nodes: {
				id: string;
				name: string;
				isGroup: boolean;
				team: { id: string } | null;
			}[];
		};
	}>(
		token,
		`query PrefixLabels($id: String!, $prefix: String!) {
			issue(id: $id) { id team { id } labels(first: ${EDIT_LABELS}) { nodes { id name } } }
			issueLabels(first: 100, filter: { name: { startsWithIgnoreCase: $prefix } }) {
				nodes { id name isGroup team { id } }
			}
		}`,
		{ id: issueId, prefix: lower },
	);
	if (!found.issue) throw new ProviderError("invalidRule");
	const teamId = found.issue.team?.id;
	const rest = (name: string) => name.slice(lower.length).trim();
	const usable = found.issueLabels.nodes.filter(
		(l) =>
			!l.isGroup &&
			(!l.team || l.team.id === teamId) &&
			l.name.toLowerCase().startsWith(lower),
	);
	const label = usable.find((l) => pick(rest(l.name)));
	if (!label) return null;
	const others = new Set([
		...usable.map((l) => l.id),
		...found.issue.labels.nodes
			.filter((l) => l.name.toLowerCase().startsWith(lower))
			.map((l) => l.id),
	]);
	others.delete(label.id);
	await updateIssue(token, found.issue.id, labelChange(label.id, [...others]));
	return label.name;
}

/**
 * App from the project: moves the issue to the project with this name
 * (without case) that the issue's team works in. Resolves with the
 * project's name, or null when the team has no such project.
 */
export async function setIssueProject(
	token: string,
	issueId: string,
	name: string,
): Promise<string | null> {
	const found = await linearRequest<{
		issue: { id: string; team: { id: string } | null } | null;
		projects: {
			nodes: { id: string; name: string; teams: { nodes: { id: string }[] } }[];
		};
	}>(
		token,
		`query Projects($id: String!, $name: String!) {
			issue(id: $id) { id team { id } }
			projects(first: 20, filter: { name: { eqIgnoreCase: $name } }) {
				nodes { id name teams(first: 20) { nodes { id } } }
			}
		}`,
		{ id: issueId, name },
	);
	if (!found.issue) throw new ProviderError("invalidRule");
	const teamId = found.issue.team?.id;
	const project = found.projects.nodes.find((p) =>
		p.teams.nodes.some((team) => team.id === teamId),
	);
	if (!project) return null;
	await updateIssue(token, found.issue.id, { projectId: project.id });
	return project.name;
}
