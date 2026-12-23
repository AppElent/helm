---
type: standard
kind: platform
description: Read before reporting any change as complete or accepted.
version: 3.0.0
applies_to: [all]
---

# Verification

Completion claims rest on the target's checks and observed runtime evidence, with untested paths stated.

## Rules

- Run the affected target's configured checks. Start with the changed behavior and failure paths, then complete its required gates. Build shared workspace outputs before dependent checks. A root suite does not cover an excluded target. Preserve assertions and checks; report pre-existing failures with evidence.
- For runtime work, identify the revision, bundle, backend, and device/browser before writes. Use the host's shared preview/device tools when available. Exercise the changed journey, recovery, and refresh/reopen; identify inaccessible paths.
- For mobile runtime work driven by an automation tool such as `agent-device`, run the loop: open the app, act, read the UI diff each action returns, then assert the end state (for example `wait text "…"`). A screenshot alone is not verification. Prefer id selectors (`testID` maps to Android's `resource-id`) over text selectors, since visible text changes with locale.
- For a supplied design, verify each state as [design studies](design-studies.md#verify) describes.
- For native sheets, keyboard accessories, overlays, or platform hosts, run the [editors](editors.md#verify) flow before polishing.
- Verify supported themes/locales, larger text, accessibility, Back/dismissal, relevant gestures, and offline/error states. Capture motion as a recording; a still image cannot verify it. Physical hardware is needed for tactile haptics.
- Automated tests, bundle exports, device behavior, and provider delivery are separate evidence. Record untested paths explicitly.

## Stop hook

A Claude Code session in an app cannot end while lint, types or related tests fail on its changes: the Stop hook [`stop-checks.mjs`](verification/stop-checks.mjs) runs on each attempt to finish.

- It checks the files changed since the branch left the default branch, untracked included, so keep tool output (`.wrangler`, `.expo`, `dist`) in `.gitignore`. No changes, or changes that already passed, exit at once.
- Deletions, and a rename's old path, still select packages for `typecheck`.
- It runs `biome check` on the changed files, `pnpm run typecheck` in each changed workspace package and its `workspace:` dependents (skipping one the root `typecheck` already filters to), then `vitest related` and `jest --findRelatedTests` (at most 4 workers on a Mac outside CI). A full run takes 20 to 30 seconds, a repeat of a passed state under one.
- A failure exits 2 with the check, its command and its last output lines. Fix the cause and try again; never weaken or skip a check to get past it.
- It never blocks on a timeout (180-second budget, `APPELENT_STOP_CHECKS_BUDGET_MS`), a check that cannot start or missing `node_modules`, and after 3 blocked attempts in a row (`APPELENT_STOP_CHECKS_MAX_BLOCKS`) it lets the session end and tells the user the checks still fail. A new user message resets the count.
- It is a fast first gate: `pnpm verify` and CI still run before a PR is reported done.
- `APPELENT_STOP_CHECKS=off` turns it off, for example for a read-only session.
- Only Claude Code runs it; Codex and Grok threads in T3 keep `pnpm verify` as an explicit step before they report done.

## Implementation

1. Report results in the PR. Write a verification [record](documentation.md#records) only when a contract or decision cites the evidence.
2. Save noisy diagnostic output locally and inspect the failure excerpt with its exit status.
3. Stop hook: copy `docs/standards/verification/stop-checks.mjs` to `.claude/hooks/stop-checks.mjs`, and register it in `.claude/settings.json`:

   ```json
   "Stop": [{ "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/stop-checks.mjs\"", "timeout": 240 }] }]
   ```

## Verify

- Documentation-only changes need the [documentation](documentation.md#verify) checks.
- `node scripts/check-project.mjs --strict` fails when the Stop hook is not registered or `.claude/hooks/stop-checks.mjs` is missing, and warns when it differs from the distributed copy.
