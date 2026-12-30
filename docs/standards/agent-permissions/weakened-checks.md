---
type: standard
kind: capability
description: Read when adding or changing the weakened-checks workflow, when it fails a pull request, or when an agent edit of `.claude/hooks/**` or `.claude/settings.json` is denied in an app.
version: 2.2.0
applies_to: [web, mobile, backend]
---

# Weakened checks

Agents do not weaken the checks their work is held to (APP-1891).

## Rules

- **Protected settings.** Apps include all `APP_DENY` rules in `permissions.deny`. `Edit(/.claude/hooks/**)` and `Edit(/.claude/settings.json)` protect hooks and settings. The leading slash anchors paths at the project root. `Edit` covers every file-writing tool. `Write` matches nothing. Developer Home keeps its source editable. During sync, `node scripts/agent-settings.mjs` copies hooks and adds missing rules and registrations, preserving other settings. Explain any other changes in a PR. Workflows stay editable for deployments.

The [workflow](templates/weakened-checks.yml) runs `scripts/weakened-checks.mjs` on each pull request. It flags these changes.

- **Tests.** Add `.skip`, `.only`, `.skipIf`, `.fixme`, `.fails`, `{ skip: true }` or `.todo` with a function. Markers count per test name, ignoring comments, strings and conditional skips such as `test.skip(isPhone(page), 'why')` or `it.skipIf(cond)`. Moving tests outside test paths or deleting a test file also counts unless its module goes too or the file returns under another extension. A helper can leave a test directory if both versions contain only types, function declarations and literal constants, and a leading relative import or re-export resolves to the new file. Named tests stay protected. Without Node’s `stripTypeScriptTypes`, TypeScript moves still need review.
- **Coverage.** Lower or remove a threshold for lines, branches, functions or statements. Renaming a scope or adding a looser threshold than the file’s strictest also counts.
- **Lint.** Lower or remove a rule, turn off `recommended` or add a rule below `warn`. The script reads whole configs, including multiline `[level, options]`. It compares global settings and literal file patterns in Biome overrides (`includes`) and ESLint flat config (`files`, `ignores`) separately. Renaming or removing a protected scope counts even if another gets stricter. Review computed selectors, YAML blocks and overlapping overrides by hand.
- **Other checks.** Disable a TypeScript strictness flag in `tsconfig*.json`, delete the check, edit its workflow or submit a patch the script cannot match to a file.

The workflow uses `pull_request` because GitHub blocks `pull_request_target` on public repos. It runs the default branch’s script and reads the PR as Git data without executing its code. Review the PR’s workflow for removed steps.

For an intended change, explain why in the PR and add **`allow-weaker-checks`**. The label reruns the check and turns failures into warnings. Agents may add it only when the issue requests the change, never just to pass CI.

## Implementation

1. Add the `APP_DENY` rules to `permissions.deny`. `node scripts/agent-settings.mjs` adds them, installs the hooks of [agent permissions](../agent-permissions.md#implementation) and the [Stop hook](../verification.md#stop-hook) in one go.
2. Once `scripts/weakened-checks.mjs` is on `main`, copy [`weakened-checks.yml`](templates/weakened-checks.yml) unchanged to `.github/workflows/weakened-checks.yml`, add the `weakened-checks` job to the `main` ruleset's required checks once it has run on `main`, and create the label: `gh label create allow-weaker-checks --color FBCA04 --description "Allows a pull request to weaken tests, coverage, lint or type checks on purpose"`.

From 2.0 or 2.1, sync `scripts/weakened-checks.mjs` with the next toolkit update. From 1.x, also copy the new template over the workflow.

Upgrading an app from agent permissions 4.0 or earlier: run `node scripts/agent-settings.mjs` after the sync and commit what it changes, then do step 2.

## Verify

- In an app, `node scripts/check-project.mjs --strict` also fails when a rule in `APP_DENY` is missing or, with a toolkit sync receipt, when `.claude/settings.json` is missing, and `node scripts/agent-settings.mjs --check` prints "Agent settings and hooks are current". An Edit of `.claude/hooks/stop-checks.mjs` by an agent in the app is denied.
- A pull request that adds `it.skip` or deletes a test file fails the `weakened-checks` job, and passes with a warning once it has the `allow-weaker-checks` label.
