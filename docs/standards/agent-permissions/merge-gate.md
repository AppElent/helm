---
type: standard
kind: capability
description: Read when a merge is refused with "merge refused", when changing how agents merge pull requests, or when adding a merge tool.
version: 1.3.0
applies_to: [web, mobile, backend]
---

# Merge gate

A pull request merges only when its checks are green (APP-1889). The guard also protects repositories without required checks, including private developer-home.

## Rules

- [`irreversible-guard.mjs`](irreversible-guard.mjs) refuses a merge while a check on the PR head fails, is cancelled or pending, or before any check is reported. Where the repo requires checks, only those count; elsewhere every check does, and CI's `check` job must be among them. `skipping` counts as green.
- It covers `gh pr merge` (also wrapped, by URL, `--repo` or `GH_REPO`), `gh api -X PUT repos/O/R/pulls/N/merge`, and the MCP tools matching `MERGE_TOOL`: T3 `pull_request_merge` and a GitHub `merge_pull_request` (also Codex's `github_merge_pull_request`). Linear `MergePullRequest`, a GraphQL merge and a T3 `stack` merge are refused, since the guard cannot tell which checks apply.
- The merge is bound to the head whose checks were read, so a later push cannot ride along: T3 `expectedHeadSha`, `gh pr merge --match-head-commit SHA`, `-f sha=SHA` on the REST merge, or a `sha` argument on a GitHub merge tool must name that head; a GitHub tool without one is refused. The refusal names the head.
- For other PRs, `--auto` passes only where the repo requires checks and without `--admin`: GitHub then waits for them. Without rules it would merge at once, so it is gated.
- A PR changing any `pnpm-lock.yaml` must include the live base branch. Merge these PRs one at a time without `--auto`, which could merge later against a different base. If behind, rebase (`@dependabot rebase` for Dependabot) and wait for green checks on the new head. Check again before each merge.
- Unreadable checks, incomplete file lists or an unknown lockfile comparison block merging. Retry later.
- Claude Code: the `Bash` hook, plus the same command under the matcher `MERGE_MATCHER` (`scripts/lib/project/agent-permissions.mjs`), which `scripts/agent-settings.mjs` registers. For Codex and Antigravity, [install both provider guards](codex.md).

From 1.1: sync the guard. If the working directory after `cd` is uncertain, give an explicit PR URL or `-R owner/repo`.

## Emergency bypass

Eric merges on GitHub or in his own terminal; the hook runs only inside agent sessions. Agents never get an override, flag or allow rule for it.
