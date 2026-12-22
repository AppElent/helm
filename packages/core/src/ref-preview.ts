import { nativeAppUrl } from "./ref-url.ts";

/**
 * The short preview of a Linear issue or GitHub PR that Helm shows before it
 * hands the link to the app (APP-1944). Helm reads it with the user's own
 * connection, so it works for any workspace or repository they can see.
 */

export type IssuePreview = {
	kind: "issue";
	url: string;
	/** "APP-1944". */
	key: string;
	title: string;
	state?: string;
	/** Linear's state type: `started`, `completed`, `canceled`, … */
	stateType?: string;
	assignee?: string;
	project?: string;
	/** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
	priority: number;
};

export type PrPreview = {
	kind: "pr";
	url: string;
	/** "AppElent/helm". */
	repo: string;
	number: number;
	title: string;
	state: "open" | "draft" | "merged" | "closed";
	checks?: "passing" | "failing" | "running";
	review?: "approved" | "changesRequested" | "pending";
	headSha: string;
};

export type RefPreview = IssuePreview | PrPreview;

/** What to read: parsed from the ref's own link, never from free text. */
export type PreviewTarget =
	| { provider: "linear"; workspace: string; key: string }
	| { provider: "github"; owner: string; repo: string; number: number };

/** How long a preview is reused before Helm reads it again. */
export const PREVIEW_TTL_MS = 2 * 60_000;

const LINEAR_ISSUE =
	/^https:\/\/linear\.app\/([\w-]+)\/issue\/([A-Za-z0-9]+-\d+)(?:[/?#]|$)/;
const GITHUB_PR =
	/^https:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#]|$)/;

/**
 * The issue or PR a ref points at, when Helm can preview it: an `issue` ref
 * with a Linear issue link, or a `pr` ref with a GitHub pull request link.
 */
export function previewTarget(ref: {
	kind: string;
	url?: string;
}): PreviewTarget | undefined {
	const url = nativeAppUrl(ref.url);
	if (!url) return undefined;
	if (ref.kind === "issue") {
		const match = LINEAR_ISSUE.exec(url);
		if (match?.[1] && match[2])
			return {
				provider: "linear",
				workspace: match[1],
				key: match[2].toUpperCase(),
			};
	}
	if (ref.kind === "pr") {
		const match = GITHUB_PR.exec(url);
		if (match?.[1] && match[2] && match[3])
			return {
				provider: "github",
				owner: match[1],
				repo: match[2],
				number: Number(match[3]),
			};
	}
	return undefined;
}

/**
 * Whether tapping this ref opens the preview: Helm can read the target and
 * the user has a working connection for its provider. Without one the link
 * goes straight to the app.
 */
export function canPreview(
	ref: { kind: string; url?: string },
	connections: readonly { kind: string; provider: string; status: string }[],
): boolean {
	const target = previewTarget(ref);
	if (!target) return false;
	return connections.some(
		(c) =>
			c.kind === "issues" &&
			c.status === "active" &&
			c.provider.toLowerCase() === target.provider,
	);
}

/** The cache key of a ref's preview: its link. */
export function previewKey(ref: { url?: string }): string {
	return nativeAppUrl(ref.url) ?? "";
}

type PrState = { state: string; draft?: boolean; merged?: boolean };

/** A GitHub pull request's state as the preview shows it. */
export function prState(pr: PrState): PrPreview["state"] {
	if (pr.merged) return "merged";
	if (pr.state === "closed") return "closed";
	return pr.draft ? "draft" : "open";
}

/**
 * The checks on a commit as one word: failing when any failed, running while
 * any runs, passing when all finished well, `undefined` without checks.
 */
export function checksSummary(
	runs: readonly { status: string; conclusion: string | null }[],
): PrPreview["checks"] {
	if (runs.length === 0) return undefined;
	const failed = new Set([
		"failure",
		"timed_out",
		"cancelled",
		"action_required",
		"startup_failure",
	]);
	if (runs.some((r) => r.conclusion && failed.has(r.conclusion)))
		return "failing";
	if (runs.some((r) => r.status !== "completed")) return "running";
	return "passing";
}

/**
 * The review state from a PR's reviews, oldest first: each reviewer's last
 * deciding review counts. Changes requested wins over approved.
 */
export function reviewSummary(
	reviews: readonly { user: string; state: string }[],
): PrPreview["review"] {
	const last = new Map<string, string>();
	for (const review of reviews)
		if (review.state === "APPROVED" || review.state === "CHANGES_REQUESTED")
			last.set(review.user, review.state);
		else if (review.state === "DISMISSED") last.delete(review.user);
	const states = [...last.values()];
	if (states.includes("CHANGES_REQUESTED")) return "changesRequested";
	if (states.includes("APPROVED")) return "approved";
	return "pending";
}
