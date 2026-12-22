---
type: standard
kind: capability
description: Read when adding or changing the weakened-checks workflow, when it fails a pull request, or when an agent edit of `.claude/hooks/**` or `.claude/settings.json` is denied in an app.
version: 1.0.0
applies_to: [web, mobile, backend]
---

# Weakened checks

Agents do not weaken the checks their work is held to (APP-1891).

## Rules

- **Protected settings.** In an app, `permissions.deny` also holds every rule in `APP_DENY` (`Edit(/.claude/hooks/**)` and `Edit(/.claude/settings.json)`), so an agent's file tools cannot change the hooks or this deny list. `/` anchors the path at the project root, and `Edit(…)` covers every file-writing tool (a `Write(…)` rule matches nothing). developer-home is the source and keeps its own hooks and settings editable. A toolkit sync updates both with `node scripts/agent-settings.mjs`, which copies the hooks and adds missing deny rules and registrations, keeping other settings. Any other change to these files is a deliberate pull request that says why. `.github/workflows/**` stays editable for deploy work.
- **Weakened checks.** The [`weakened-checks.yml`](templates/weakened-checks.yml) workflow runs `scripts/weakened-checks.mjs` on each pull request and fails it when it adds `.skip`, `.only`, `.skipIf`, `.fixme`, `.fails`, `{ skip: true }` or `.todo` (with a function) on a test (a runtime skip under a condition, `test.skip(isPhone(page), 'why')` or `it.skipIf(cond)`, does not count), deletes a test file (unless the module it covers goes with it, or it comes back under another extension) or moves it out of the test paths, lowers or removes a coverage threshold (`lines`, `branches`, `functions`, `statements`), lowers a lint rule, turns off `recommended` or adds a rule below `warn` in the Biome or ESLint config, turns off a TypeScript strictness flag in a `tsconfig*.json`, deletes the check, or has a patch the script cannot match to a file. It compares markers per test name, ignoring comments and strings, reads Biome and ESLint levels (also `[level, options]`, over several lines) and coverage thresholds from the whole config file, per scope (failing closed: a threshold moved under another name, or a new one looser than the strictest the file had, needs the label), and reads the diff with git alone. The workflow runs on `pull_request_target` and takes the script from the default branch, and it fetches the pull request's commits as git data without checking them out: a pull request, also one from a fork or stacked on another branch, cannot change or drop the check it is held to, and no code from it runs. The pull request that installs the check is therefore not checked. For an intended change, explain it in the pull request and add the **`allow-weaker-checks`** label: failures become warnings, and the label change reruns the check. An agent adds the label only for a change its issue asks for, never to get its own work green.

## Implementation

1. Add the `APP_DENY` rules to `permissions.deny`. `node scripts/agent-settings.mjs` adds them, installs the hooks of [agent permissions](../agent-permissions.md#implementation) and the [Stop hook](../verification.md#stop-hook) in one go; `--check` lists what it would change.
2. Copy [`weakened-checks.yml`](templates/weakened-checks.yml) unchanged to `.github/workflows/weakened-checks.yml`, add the `weakened-checks` job to the `main` ruleset's required checks once it has run on `main`, and create the label: `gh label create allow-weaker-checks --color FBCA04 --description "Allows a pull request to weaken tests, coverage, lint or type checks on purpose"`.

Upgrading an app from agent permissions 4.0 or earlier: run `node scripts/agent-settings.mjs` after the sync and commit what it changes, then do step 2.

## Verify

- In an app, `node scripts/check-project.mjs --strict` also fails when a rule in `APP_DENY` is missing or, with a toolkit sync receipt, when `.claude/settings.json` is missing, and `node scripts/agent-settings.mjs --check` prints "Agent settings and hooks are current". An Edit of `.claude/hooks/stop-checks.mjs` by an agent in the app is denied.
- A pull request that adds `it.skip` or deletes a test file fails the `weakened-checks` job, and passes with a warning once it has the `allow-weaker-checks` label.
