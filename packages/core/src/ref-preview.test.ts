import { describe, expect, it } from "vitest";
import {
	canPreview,
	checksSummary,
	previewTarget,
	prState,
	reviewSummary,
} from "./ref-preview.ts";

const ISSUE = "https://linear.app/appelent/issue/APP-1944/a-slug";
const PR = "https://github.com/AppElent/helm/pull/94";

describe("previewTarget", () => {
	it("reads a Linear issue from any workspace", () => {
		expect(previewTarget({ kind: "issue", url: ISSUE })).toEqual({
			provider: "linear",
			workspace: "appelent",
			key: "APP-1944",
		});
		expect(
			previewTarget({
				kind: "issue",
				url: "https://linear.app/acme/issue/eng-7",
			}),
		).toEqual({ provider: "linear", workspace: "acme", key: "ENG-7" });
	});

	it("reads a GitHub pull request from any repository", () => {
		expect(previewTarget({ kind: "pr", url: `${PR}/files` })).toEqual({
			provider: "github",
			owner: "AppElent",
			repo: "helm",
			number: 94,
		});
	});

	it.each([
		{ kind: "pr", url: ISSUE },
		{ kind: "issue", url: PR },
		{ kind: "issue", url: "https://linear.app/appelent/project/helm" },
		{ kind: "pr", url: "https://github.com/AppElent/helm/issues/3" },
		{ kind: "issue", url: "https://evil.example/appelent/issue/APP-1" },
		{ kind: "thread", url: "t3-thread://v2/env/thread:x" },
		{ kind: "issue", url: undefined },
	])("has nothing to preview for %o", (ref) => {
		expect(previewTarget(ref)).toBeUndefined();
	});
});

describe("canPreview", () => {
	const linear = { kind: "issues", provider: "Linear", status: "active" };

	it("needs a working issues connection for the provider", () => {
		expect(canPreview({ kind: "issue", url: ISSUE }, [linear])).toBe(true);
		expect(canPreview({ kind: "pr", url: PR }, [linear])).toBe(false);
		expect(
			canPreview({ kind: "issue", url: ISSUE }, [
				{ ...linear, status: "revoked" },
			]),
		).toBe(false);
		expect(
			canPreview({ kind: "issue", url: ISSUE }, [{ ...linear, kind: "code" }]),
		).toBe(false);
		expect(canPreview({ kind: "issue", url: ISSUE }, [])).toBe(false);
	});
});

describe("prState", () => {
	it("tells merged, closed, draft and open apart", () => {
		expect(prState({ state: "closed", merged: true })).toBe("merged");
		expect(prState({ state: "closed" })).toBe("closed");
		expect(prState({ state: "open", draft: true })).toBe("draft");
		expect(prState({ state: "open" })).toBe("open");
	});
});

describe("checksSummary", () => {
	it("is failing over running over passing", () => {
		const ok = { status: "completed", conclusion: "success" };
		const skip = { status: "completed", conclusion: "skipped" };
		const run = { status: "in_progress", conclusion: null };
		const bad = { status: "completed", conclusion: "failure" };
		expect(checksSummary([])).toBeUndefined();
		expect(checksSummary([ok, skip])).toBe("passing");
		expect(checksSummary([ok, run])).toBe("running");
		expect(checksSummary([run, bad])).toBe("failing");
	});
});

describe("reviewSummary", () => {
	it("counts each reviewer's last deciding review", () => {
		expect(reviewSummary([])).toBe("pending");
		expect(
			reviewSummary([
				{ user: "a", state: "CHANGES_REQUESTED" },
				{ user: "a", state: "COMMENTED" },
				{ user: "a", state: "APPROVED" },
			]),
		).toBe("approved");
		expect(
			reviewSummary([
				{ user: "a", state: "APPROVED" },
				{ user: "b", state: "CHANGES_REQUESTED" },
			]),
		).toBe("changesRequested");
		expect(
			reviewSummary([
				{ user: "a", state: "APPROVED" },
				{ user: "a", state: "DISMISSED" },
			]),
		).toBe("pending");
	});
});
