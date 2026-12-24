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
export type ProviderFailure =
	| "unreachable"
	| "revoked"
	| "invalidRule"
	| "rateLimited";

/**
 * What Linear said behind an "invalidRule" from {@link linearRequest}:
 * `invalidInput` (INVALID_INPUT, such as an unknown id), `forbidden` (403 or
 * FORBIDDEN) or `validation` (GRAPHQL_VALIDATION_FAILED). Callers that only
 * word the failure ignore it; {@link commentExists} needs it.
 */
export type ProviderErrorReason = "invalidInput" | "forbidden" | "validation";

export class ProviderError extends Error {
	constructor(
		readonly failure: ProviderFailure,
		message?: string,
		readonly reason?: ProviderErrorReason,
		/** With "rateLimited": when Linear said to try again, if it said. */
		readonly retryAt?: number,
	) {
		super(message ?? failure);
		this.name = "ProviderError";
	}
}

type GraphQLErrorExtensions = { code?: string; type?: string };

type GraphQLResponse<T> = {
	data?: T;
	errors?: { message?: string; extensions?: GraphQLErrorExtensions }[];
};

/**
 * Stops one run's calls on a connection once Linear rate-limits it
 * (APP-1197): the user's hourly budget is shared by all their sources, so
 * the next request would be refused as well.
 */
export type RateGate = { limited?: ProviderError };

/** Linear's reset headers name a time in epoch milliseconds. */
const RESET_HEADERS = [
	"x-ratelimit-requests-reset",
	"x-ratelimit-complexity-reset",
	"x-ratelimit-endpoint-requests-reset",
] as const;

/**
 * When a rate-limited request may be tried again: `Retry-After` (seconds)
 * when sent, else the latest reset header in the future, else undefined.
 */
export function rateLimitRetryAt(
	headers: Headers,
	now: number,
): number | undefined {
	const header = headers.get("retry-after")?.trim();
	if (header) {
		// Seconds, or an HTTP date (RFC 9110 § 10.2.3).
		const at = /^\d+$/.test(header)
			? now + Number(header) * 1000
			: Date.parse(header);
		if (Number.isFinite(at) && at > now) return at;
	}
	const resets = RESET_HEADERS.map((name) => Number(headers.get(name))).filter(
		(at) => Number.isFinite(at) && at > now,
	);
	return resets.length ? Math.max(...resets) : undefined;
}

/**
 * Records a rate limit on the run's gate. Requests already on their way can
 * be refused too; the latest retry time any of them named stands.
 */
function limit(gate: RateGate | undefined, response: Response): ProviderError {
	const retryAt = rateLimitRetryAt(response.headers, Date.now());
	const known = gate?.limited?.retryAt;
	const error = new ProviderError(
		"rateLimited",
		undefined,
		undefined,
		known === undefined
			? retryAt
			: retryAt === undefined
				? known
				: Math.max(known, retryAt),
	);
	if (gate) gate.limited = error;
	return error;
}

function normalizedErrorType(extensions?: GraphQLErrorExtensions): string {
	return (extensions?.type ?? "").toLowerCase().replace(/[\s_]+/g, "");
}

/**
 * The reason behind an "invalidRule" answer, or undefined when the errors hold
 * none. Forbidden and validation win over invalid input, so a mixed answer
 * never reads as a plain unknown id.
 */
function invalidRuleReason(
	errors: NonNullable<GraphQLResponse<unknown>["errors"]>,
): ProviderErrorReason | undefined {
	const reasons = errors.map((e): ProviderErrorReason | undefined => {
		const code = e.extensions?.code;
		const type = normalizedErrorType(e.extensions);
		if (code === "FORBIDDEN" || type === "forbidden") return "forbidden";
		if (code === "GRAPHQL_VALIDATION_FAILED") return "validation";
		if (code === "INVALID_INPUT" || type === "invalidinput")
			return "invalidInput";
		return undefined;
	});
	if (reasons.includes("forbidden")) return "forbidden";
	if (reasons.includes("validation")) return "validation";
	if (reasons.includes("invalidInput")) return "invalidInput";
	return undefined;
}

export async function linearRequest<T>(
	token: string,
	query: string,
	variables: Record<string, unknown> = {},
	gate?: RateGate,
): Promise<T> {
	if (gate?.limited) throw gate.limited;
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
	if (response.status === 429) throw limit(gate, response);
	if (response.status === 401) throw new ProviderError("revoked");
	if (response.status === 403)
		throw new ProviderError("invalidRule", undefined, "forbidden");
	const body = (await response.json().catch(() => ({}))) as GraphQLResponse<T>;
	const errors = body.errors ?? [];
	if (errors.some((e) => e.extensions?.code === "RATELIMITED"))
		throw limit(gate, response);
	if (
		errors.some(
			(e) =>
				e.extensions?.code === "AUTHENTICATION_ERROR" ||
				normalizedErrorType(e.extensions) === "authenticationerror",
		)
	)
		throw new ProviderError("revoked");
	const reason = invalidRuleReason(errors);
	if (reason) throw new ProviderError("invalidRule", undefined, reason);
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
	requiredTeam?: string,
	gate?: RateGate,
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
			gate,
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
			gate,
		);
		issues.push(...data.issues.nodes);
	}
	issues.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
	// Issues can move between the id search and the detail request.
	const kept = requiredTeam
		? issues.filter((issue) => issue.team?.id === requiredTeam)
		: issues;
	return { issues: kept, total: ids.length - (issues.length - kept.length) };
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
 * points, which keeps the catalog near half of Linear's limit. A project in
 * more teams reads the rest in follow-up pages (`moreProjectTeams`).
 */
const PROJECT_TEAMS = 10;
/** Teams read per follow-up page, and projects per follow-up request. */
const MORE_TEAMS = 50;
const MORE_PROJECTS = 10;

type PageInfo = { hasNextPage: boolean; endCursor: string | null };

/**
 * Pages read past the first of a catalog list or an edit's label lookup,
 * `LIST_PAGE` each: 5,250 projects or labels, a bound on a runaway
 * workspace. An edit's lookup reads a subset of the catalog's labels with
 * the same page size and bound, so every label the picker offers is one
 * the edit finds.
 */
const MORE_PAGES = 20;
const LIST_PAGE = 250;

/**
 * Reads the pages after `first` of one connection (`field` in `query`,
 * which takes `$after`), up to `MORE_PAGES`.
 */
async function morePages<T>(
	token: string,
	query: string,
	field: string,
	first: { nodes: T[]; pageInfo?: PageInfo },
	variables: Record<string, unknown> = {},
): Promise<T[]> {
	const nodes = [...first.nodes];
	let page = first.pageInfo;
	for (let read = 0; page?.hasNextPage && read < MORE_PAGES; read++) {
		const data = await linearRequest<
			Record<string, { nodes: T[]; pageInfo: PageInfo }>
		>(token, query, { ...variables, after: page.endCursor });
		const next = data[field];
		if (!next) break;
		nodes.push(...next.nodes);
		page = next.pageInfo;
	}
	return nodes;
}

const PROJECT_FIELDS = `id name teams(first: ${PROJECT_TEAMS}) { nodes { id } pageInfo { hasNextPage endCursor } }`;
const LABEL_FIELDS = "id name color isGroup parent { id } team { id }";

type CatalogProject = { id: string; name: string; teams: TeamPage };
type CatalogLabel = {
	id: string;
	name: string;
	color: string;
	isGroup: boolean;
	parent: { id: string } | null;
	team: { id: string } | null;
};

type TeamPage = {
	nodes: { id: string }[];
	pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

/**
 * Reads the teams of projects past their first page, a few projects per
 * request, so Triaged's App picker offers a project in any of its teams.
 */
async function moreProjectTeams(
	token: string,
	projects: { id: string; teamIds: string[]; after: string | null }[],
): Promise<void> {
	let open = projects.filter((project) => project.after);
	while (open.length) {
		const batch = open.slice(0, MORE_PROJECTS);
		const vars: Record<string, unknown> = {};
		const params: string[] = [];
		const fields = batch.map((project, i) => {
			vars[`p${i}`] = project.id;
			vars[`c${i}`] = project.after;
			params.push(`$p${i}: String!`, `$c${i}: String`);
			return `p${i}: project(id: $p${i}) { teams(first: ${MORE_TEAMS}, after: $c${i}) { nodes { id } pageInfo { hasNextPage endCursor } } }`;
		});
		const data = await linearRequest<
			Record<string, { teams: TeamPage } | null>
		>(
			token,
			`query ProjectTeams(${params.join(", ")}) { ${fields.join(" ")} }`,
			vars,
		);
		batch.forEach((project, i) => {
			const page = data[`p${i}`]?.teams;
			project.teamIds.push(...(page?.nodes.map((team) => team.id) ?? []));
			project.after = page?.pageInfo.hasNextPage
				? page.pageInfo.endCursor
				: null;
		});
		open = open.filter((project) => project.after);
	}
}

export async function catalog(
	token: string,
	teamId?: string,
): Promise<LinearCatalog> {
	type Node<T> = { nodes: T[] };
	type Users = Node<{ id: string; name: string; active: boolean }>;
	type States = Node<{
		id: string;
		name: string;
		type: string;
		team: { id: string };
	}>;
	const stateFields = "nodes { id name type team { id } }";
	const pickerFields = teamId
		? `team(id: $teamId) {
			members(first: 250) { nodes { id name active } }
			states(first: 250) { ${stateFields} }
		}`
		: `users(first: 250) { nodes { id name active } }
			workflowStates(first: 250) { ${stateFields} }`;
	const data = await linearRequest<{
		viewer: { id: string };
		teams: Node<{ id: string; key: string; name: string }>;
		projects: Node<CatalogProject> & { pageInfo?: PageInfo };
		issueLabels: Node<CatalogLabel> & { pageInfo?: PageInfo };
		workflowStates?: States;
		users?: Users;
		team?: { members: Users; states: States } | null;
	}>(
		token,
		`query Catalog${teamId ? "($teamId: String!)" : ""} {
			viewer { id }
			teams(first: 100) { nodes { id key name } }
			projects(first: ${LIST_PAGE}) { nodes { ${PROJECT_FIELDS} } pageInfo { hasNextPage endCursor } }
			issueLabels(first: ${LIST_PAGE}) { nodes { ${LABEL_FIELDS} } pageInfo { hasNextPage endCursor } }
			${pickerFields}
		}`,
		teamId ? { teamId } : {},
	);
	// Past 250 projects or labels the catalog reads on, so a team's project
	// or a group's label on a later page is still offered.
	const [projectNodes, labelNodes] = await Promise.all([
		morePages<CatalogProject>(
			token,
			`query MoreProjects($after: String) { projects(first: ${LIST_PAGE}, after: $after) { nodes { ${PROJECT_FIELDS} } pageInfo { hasNextPage endCursor } } }`,
			"projects",
			data.projects,
		),
		morePages<CatalogLabel>(
			token,
			`query MoreLabels($after: String) { issueLabels(first: ${LIST_PAGE}, after: $after) { nodes { ${LABEL_FIELDS} } pageInfo { hasNextPage endCursor } } }`,
			"issueLabels",
			data.issueLabels,
		),
	]);
	const projects = projectNodes.map((project) => ({
		id: project.id,
		name: project.name,
		teamIds: project.teams.nodes.map((team) => team.id),
		after: project.teams.pageInfo?.hasNextPage
			? project.teams.pageInfo.endCursor
			: null,
	}));
	await moreProjectTeams(token, projects);
	return {
		viewerId: data.viewer.id,
		teams: data.teams.nodes,
		projects: projects.map(({ id, name, teamIds }) => ({ id, name, teamIds })),
		labels: labelNodes.map((label) => ({
			id: label.id,
			name: label.name,
			color: label.color,
			isGroup: label.isGroup,
			parentId: label.parent?.id,
			teamId: label.team?.id,
		})),
		states: (
			(teamId ? data.team?.states : data.workflowStates)?.nodes ?? []
		).map((state) => ({
			id: state.id,
			name: state.name,
			type: state.type,
			teamId: state.team.id,
		})),
		users: ((teamId ? data.team?.members : data.users)?.nodes ?? [])
			.filter((user) => user.active)
			.map(({ id, name }) => ({ id, name })),
	};
}

/**
 * Route action `issue.comment`: a comment on the issue, by id or key.
 * `commentId` is a UUID v4 every retry of one delivery repeats. When the
 * create fails (a timeout after Linear saved it, Linear returning
 * `success: false`, or Linear refusing the id because a comment has it
 * already), a comment with that id on this issue means an earlier attempt
 * got through: that counts as posted, never as a second one.
 * A check that gets no answer proves nothing either way, so it fails as
 * "unreachable" and the delivery retries rather than failing for good.
 */
export async function commentOnIssue(
	token: string,
	issueId: string,
	body: string,
	commentId: string,
): Promise<string> {
	try {
		const data = await linearRequest<{
			commentCreate: { success: boolean; comment: { id: string } | null };
		}>(
			token,
			`mutation Comment($input: CommentCreateInput!) {
				commentCreate(input: $input) { success comment { id } }
			}`,
			{ input: { id: commentId, issueId, body } },
		);
		if (!data.commentCreate.success || !data.commentCreate.comment)
			throw new ProviderError("unreachable");
		return data.commentCreate.comment.id;
	} catch (error) {
		if (!(error instanceof ProviderError) || error.failure === "revoked")
			throw error;
		if (await commentExists(token, commentId, issueId)) return commentId;
		throw error;
	}
}

/**
 * Whether the comment with this id exists on this issue (by id or key).
 * Only Linear's INVALID_INPUT (an unknown id) means absent. Throws a
 * {@link ProviderError} when Linear gives no answer either way: "revoked"
 * for a dead token, "unreachable" for anything else, a 403 or FORBIDDEN too.
 */
async function commentExists(
	token: string,
	commentId: string,
	issueId: string,
): Promise<boolean> {
	let data: {
		comment: {
			id: string;
			issue: { id: string; identifier: string } | null;
		} | null;
	};
	try {
		data = await linearRequest<typeof data>(
			token,
			`query CommentById($id: String!) {
				comment(id: $id) { id issue { id identifier } }
			}`,
			{ id: commentId },
		);
	} catch (error) {
		// Linear answers an unknown id with INVALID_INPUT: no earlier attempt
		// landed. A 403, FORBIDDEN, a validation error, a timeout or an outage
		// says nothing about the comment, so it stays retryable.
		if (error instanceof ProviderError && error.reason === "invalidInput")
			return false;
		if (error instanceof ProviderError && error.failure === "revoked")
			throw error;
		throw new ProviderError("unreachable");
	}
	const issue = data.comment?.issue;
	return (
		!!issue &&
		(issue.id === issueId ||
			issue.identifier.toLowerCase() === issueId.toLowerCase())
	);
}

/**
 * The id of the team the issue (by id or key) is in now, read from Linear
 * rather than from Helm's copy: the dev test identity's writes check it
 * first (`confine.ts`), so an issue that moved teams after the last sync is
 * refused. Null for an issue without a team; an unknown issue fails as
 * "invalidRule".
 */
export async function issueTeamId(
	token: string,
	issueId: string,
): Promise<string | null> {
	const data = await linearRequest<{
		issue: { id: string; team: { id: string } | null } | null;
	}>(
		token,
		`query IssueTeam($id: String!) {
			issue(id: $id) { id team { id } }
		}`,
		{ id: issueId },
	);
	if (!data.issue) throw new ProviderError("invalidRule");
	return data.issue.team?.id ?? null;
}

/**
 * Route action `issue.label`: adds the label with this name, a workspace
 * label or one of the issue's team, matched without case.
 */
export async function addLabelToIssue(
	token: string,
	issueId: string,
	labelName: string,
	requiredTeam?: string,
): Promise<"added" | "missing" | "outsideTeam"> {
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
	if (requiredTeam && teamId !== requiredTeam) return "outsideTeam";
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
 * An edit Linear took: what the row shows, and the issue's `updatedAt`
 * after it (ms), which orders edits as Linear applied them.
 */
export type IssueEdit = { name: string; at: number };

/**
 * Triaged "edit fields" (APP-1198): one `issueUpdate`. Labels change with
 * `addedLabelIds`/`removedLabelIds`, so the issue's other labels stay.
 * Resolves with the issue's `updatedAt` after the write, in ms.
 */
async function updateIssue(
	token: string,
	id: string,
	input: Record<string, unknown>,
): Promise<number> {
	const data = await linearRequest<{
		issueUpdate: { success: boolean; issue: { updatedAt: string } | null };
	}>(
		token,
		`mutation IssueUpdate($id: String!, $input: IssueUpdateInput!) {
			issueUpdate(id: $id, input: $input) { success issue { updatedAt } }
		}`,
		{ id, input },
	);
	if (!data.issueUpdate.success) throw new ProviderError("unreachable");
	const at = Date.parse(data.issueUpdate.issue?.updatedAt ?? "");
	if (Number.isNaN(at)) throw new ProviderError("unreachable");
	return at;
}

/**
 * Sets Linear's priority: 1 urgent, 2 high, 3 medium, 4 low. Resolves with
 * the issue's `updatedAt` after it.
 */
export async function setIssuePriority(
	token: string,
	issueId: string,
	priority: number,
): Promise<number> {
	return await updateIssue(token, issueId, { priority });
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
 * name and when Linear took it, or null when the group has no such label.
 */
export async function setGroupLabel(
	token: string,
	issueId: string,
	groupId: string,
	pick: (name: string) => boolean,
): Promise<IssueEdit | null> {
	type Child = { id: string; name: string };
	const found = await linearRequest<{
		issue: {
			id: string;
			labels: { nodes: { id: string; parent: { id: string } | null }[] };
		} | null;
		issueLabel: { id: string } | null;
		issueLabels: { nodes: Child[]; pageInfo?: PageInfo };
	}>(
		token,
		`query GroupLabels($id: String!, $group: String!, $parent: ID!) {
			issue(id: $id) { id labels(first: ${EDIT_LABELS}) { nodes { id parent { id } } } }
			issueLabel(id: $group) { id }
			issueLabels(first: ${LIST_PAGE}, filter: { parent: { id: { eq: $parent } } }) {
				nodes { id name } pageInfo { hasNextPage endCursor }
			}
		}`,
		{ id: issueId, group: groupId, parent: groupId },
	);
	if (!found.issue || !found.issueLabel) throw new ProviderError("invalidRule");
	// Every label of the group, also past the first page: the picker offers them.
	const children = await morePages<Child>(
		token,
		`query MoreGroupLabels($parent: ID!, $after: String) {
			issueLabels(first: ${LIST_PAGE}, after: $after, filter: { parent: { id: { eq: $parent } } }) {
				nodes { id name } pageInfo { hasNextPage endCursor }
			}
		}`,
		"issueLabels",
		found.issueLabels,
		{ parent: groupId },
	);
	const label = children.find((l) => pick(l.name));
	if (!label) return null;
	const others = new Set([
		...children.map((l) => l.id),
		...found.issue.labels.nodes
			.filter((l) => l.parent?.id === groupId)
			.map((l) => l.id),
	]);
	others.delete(label.id);
	const at = await updateIssue(
		token,
		found.issue.id,
		labelChange(label.id, [...others]),
	);
	return { name: label.name, at };
}

type PrefixLabel = {
	id: string;
	name: string;
	isGroup: boolean;
	team: { id: string } | null;
};

/**
 * App from a label prefix: puts the label `{prefix}{app}` (`pick` gets what
 * follows the prefix) on the issue and takes off every other prefix label
 * the issue's team can carry, so overlapping edits leave one, as with
 * {@link setGroupLabel}. Resolves with the label's name and when Linear
 * took it, or null when no such label exists.
 */
export async function setPrefixLabel(
	token: string,
	issueId: string,
	prefix: string,
	pick: (rest: string) => boolean,
): Promise<IssueEdit | null> {
	const lower = prefix.trim().toLowerCase();
	const found = await linearRequest<{
		issue: {
			id: string;
			team: { id: string } | null;
			labels: { nodes: { id: string; name: string }[] };
		} | null;
		issueLabels: {
			nodes: PrefixLabel[];
			pageInfo?: PageInfo;
		};
	}>(
		token,
		`query PrefixLabels($id: String!, $prefix: String!) {
			issue(id: $id) { id team { id } labels(first: ${EDIT_LABELS}) { nodes { id name } } }
			issueLabels(first: ${LIST_PAGE}, filter: { name: { startsWithIgnoreCase: $prefix } }) {
				nodes { id name isGroup team { id } } pageInfo { hasNextPage endCursor }
			}
		}`,
		{ id: issueId, prefix: lower },
	);
	if (!found.issue) throw new ProviderError("invalidRule");
	const teamId = found.issue.team?.id;
	const rest = (name: string) => name.slice(lower.length).trim();
	// Every prefix label, also past the first page: the picker offers them.
	const labels = await morePages<PrefixLabel>(
		token,
		`query MorePrefixLabels($prefix: String!, $after: String) {
			issueLabels(first: ${LIST_PAGE}, after: $after, filter: { name: { startsWithIgnoreCase: $prefix } }) {
				nodes { id name isGroup team { id } } pageInfo { hasNextPage endCursor }
			}
		}`,
		"issueLabels",
		found.issueLabels,
		{ prefix: lower },
	);
	const usable = labels.filter(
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
	const at = await updateIssue(
		token,
		found.issue.id,
		labelChange(label.id, [...others]),
	);
	return { name: label.name, at };
}

/** Projects of one team read per name: same-named projects are few. */
const TEAM_PROJECTS = 50;

/**
 * App from the project: moves the issue to the project with this name
 * (without case) that the issue's team works in. Linear filters the team's
 * own projects, so a project in many teams, or a workspace with many
 * projects, still matches. Resolves with the project's name and when Linear
 * took it, or null when the team has no such project.
 */
export async function setIssueProject(
	token: string,
	issueId: string,
	name: string,
): Promise<IssueEdit | null> {
	const found = await linearRequest<{
		issue: {
			id: string;
			team: { projects: { nodes: { id: string; name: string }[] } } | null;
		} | null;
	}>(
		token,
		`query Projects($id: String!, $name: String!) {
			issue(id: $id) {
				id
				team {
					projects(first: ${TEAM_PROJECTS}, filter: { name: { eqIgnoreCase: $name } }) {
						nodes { id name }
					}
				}
			}
		}`,
		{ id: issueId, name },
	);
	if (!found.issue) throw new ProviderError("invalidRule");
	const project = found.issue.team?.projects.nodes[0];
	if (!project) return null;
	const at = await updateIssue(token, found.issue.id, {
		projectId: project.id,
	});
	return { name: project.name, at };
}
