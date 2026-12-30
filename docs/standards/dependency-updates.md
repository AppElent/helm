---
type: standard
kind: capability
description: Read when enabling or changing Dependabot, or reviewing automated dependency PRs.
version: 6.2.0
applies_to: [web, mobile, backend]
---

# Dependency updates

Dependabot delivers security fixes and routine bumps as small, reviewable PRs; agents handle majors and SDK-aligned upgrades as planned work.

## Rules

- Enable Dependabot alerts and security updates on every repository.
- Version updates never propose majors. Majors and migrations go through the `upgrade-dependencies` skill and are discussed first.
- Packages whose versions an SDK selects (Expo: `expo`, `expo-*`, `@expo/*`, `react`, `react-dom`, `react-native`, `react-native-*`, `@react-native/*`, `jest-expo`, and SDK-pinned tooling) are ignored by version updates and upgraded with `expo install --fix`.
- Packages with a committed patch (`patchedDependencies`) are ignored by version updates.
- Every `ignore` entry names `update-types`; a bare `dependency-name` ignore also blocks security updates. Ignore majors in every ecosystem entry, GitHub Actions included; `check-project` warns on one that does not.
- List peer-linked packages by exact name in one group before the dependency-type groups. Dependabot can prefer a production or development group over an earlier wildcard match; exact names outrank both, keeping a plugin and its host together. Ignore rules still apply.
- In a pnpm workspace, the npm entry uses only the workspace root (`directory: "/"`), which updates every member in `pnpm-workspace.yaml`. Entries for member directories (`/apps/mobile`, `/packages/core`) fail with `misconfigured_tooling`, so those packages get no updates, security fixes included.
- `cooldown.default-days` is at least the pnpm `minimumReleaseAge` (in days); otherwise proposed lockfiles fail frozen installs.
- Workflows and composite actions pin every action from another repository to its full 40-character commit SHA, with the exact version in a trailing comment: `uses: actions/checkout@<sha> # v7.0.1`. A tag can be moved to other code; a SHA cannot. Dependabot updates SHA and comment together. Local actions (`uses: ./.github/actions/setup`) need no pin.
- The `github-actions` entry lists every composite-action directory next to `/` (`directories: ["/", "/.github/actions/*"]`); `/` alone covers only `.github/workflows`.
- Workflows that need Actions secrets skip Dependabot PRs (`github.event.pull_request.user.login != 'dependabot[bot]'`), or the needed values are added as Dependabot secrets. Never switch to `pull_request_target` to supply them. Builds that read optional secrets (such as a source-map upload token) still pass without them.
- **Default:** a workflow labels each Dependabot PR with its blast radius: `blast-radius:low` only when every update is a patch and nothing under `.github/` changes, `blast-radius:med` otherwise, and an existing `blast-radius:high` is never lowered. Copy the [labeler template](dependency-updates/templates/dependabot-blast-radius.yml) unchanged; [blast radius](dependency-updates/blast-radius.md) holds the rules it implements.
- **Default:** weekly npm updates grouped by dependency type and minor/patch, at most 5 open PRs; monthly grouped GitHub Actions updates.
- **Default:** merge on green CI. Review changelogs unless `blast-radius:low`. File an issue for necessary code changes. Only `blast-radius:low` PRs with required checks may auto-merge. Minor updates, including dev dependencies, are `blast-radius:med`.
- Merge `pnpm-lock.yaml` PRs individually without auto-merge. Check the live base branch each time. If behind, request `@dependabot rebase` and wait for green checks on the new head.

## Implementation

[Setup](dependency-updates/setup.md).

## Verify

- `gh api repos/<owner>/<repo>/automated-security-fixes` reports `enabled: true`.
- After merge, the first run under Insights → Dependency graph → Dependabot completes without lockfile errors (Dependabot can trail new pnpm releases). A `misconfigured_tooling` error means the npm entry lists a member directory.
- The first Dependabot PR's CI passes, and secret-dependent jobs are skipped, not failed.
- If the labeler is adopted, `gh label list --search blast-radius:` lists all three labels, `.github/workflows/dependabot-blast-radius.yml` matches the template byte for byte, and the first Dependabot PR gets the expected label.
- `grep -rnE 'uses: *[^." ][^@]*@' .github | grep -vE '@[0-9a-f]{40} # v[0-9]'` prints nothing: every external action is pinned with its version comment.
