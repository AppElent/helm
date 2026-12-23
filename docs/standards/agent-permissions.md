---
type: standard
kind: capability
description: Read when changing a project's `.claude/settings.json` or hooks, adding an allow rule, when an agent command is blocked by the deny list, or before driving a simulator or emulator.
version: 4.4.0
applies_to: [web, mobile, backend]
---

# Agent permissions

## Rules

- **Reversibility test:** what an agent cannot undo is hard-blocked in every permission mode. Reversible ones are not.
- `.claude/settings.json` holds every `BASELINE_DENY` rule (`scripts/lib/project/agent-permissions.mjs`) in `permissions.deny`. Projects add rules, never drop one; deny beats allow. It covers:
  - reading secrets (exact `Read` rules there): `.env`, `.env.*`, `.dev.vars`, `.dev.vars.*` (names: `env.manifest.ts`), key and keystore files, `credentials.json`, credential folders in `~`, `~/.netrc`, `~/.npmrc`;
  - recursive deletes of home, root or a parent; force pushes and deletes of `main`/`master`;
  - `convex deploy` and Convex `--prod`; `eas submit`, `--auto-submit`, production `eas build`/`eas update`; `wrangler deploy` without a non-production `--env`;
  - scripts `deploy`, `deploy:prod*`, `ship:production`, `mobile:update:production`.
- Deny rules match the literal command, so `sh -c '…'` slips past. The `Bash` hook [`irreversible-guard.mjs`](agent-permissions/irreversible-guard.mjs) denies those in other spellings (gaps: `--local` EAS builds, `eas update --auto`, APP-1998), plus what its header lists, and asks when unsure. Merges: [merge gate](agent-permissions/merge-gate.md).
- `deploy:preview` and `deploy:staging` stay denied: they `--auto-submit` or deploy shared staging Convex.
- `rm -r` of a variable target is denied, since unattended prompts go unanswered: keep the `mktemp -d` folder or name the literal path.
- Turns no person started never ask: questions block the thread. The `AskUserQuestion` hook [`unattended-question-guard.mjs`](agent-permissions/unattended-question-guard.mjs) enforces it, names the way out and fails open without a readable transcript unless `FACTORY_UNATTENDED=1`.
- Deny list and hook change together, here first; see [weakened checks](agent-permissions/weakened-checks.md).
- Approved irreversible steps run in CI (merge, gated OTA job) or by Eric; never give an agent an allow rule or hook exception.

## Fairway (golf-app) dev Convex push

- Agents push golf-app's dev Convex only per [its binding](agent-permissions/golf-app-dev-convex.md); other apps' Convex pushes, even to `dev:`, need their own go.

## Driving simulators unattended

- Drive Simlock simulators per [mobile run](mobile-run.md) (guarded), never with the desktop iOS Simulator tool or computer use, which prompt Eric per new UDID. Unanswered, it blocks retries for a while; declined, that device for good.

## Codex and other T3 providers

- Other T3 providers ignore `.claude/settings.json`. Codex gets the guard from `~/.codex`, Antigravity from a plugin ([guards and trust](agent-permissions/codex.md)). Unguarded: Codex secret reads (APP-1979).

## Auto mode on the Mac

- Sessions in `~/Developer` load no project settings; only the classifier guards them, with Eric's user-level [`auto-mode.json`](agent-permissions/auto-mode.json) entries ([setup](agent-permissions/auto-mode.md)), which never loosen the deny list or hooks.
- Agents never edit Eric's user settings, even after approval.

## Store builds on the Mac

- Build from `~/Developer/developer-home` after `git pull --ff-only` and `pnpm install --frozen-lockfile` in the app's clean main checkout.
- Once Eric applied the current auto-mode entries (until then, ask per preview build), agents may run, for workouts, golf-app, gather, games or helm, exactly `pnpm builds build <app> preview-internal ios` or `pnpm builds build <app> preview ios`, optionally behind `caffeinate -i`, within [the daily cap](mobile-distribution.md#rules). Unknown or full: wait or ask. Only Eric uses `--over-cap`.
- `pnpm builds build <app> production ios` (`--submit` or not) and `pnpm builds build <app> preview ios --submit` each need Eric's go. Agents may send a TestFlight build to Beta App Review (`asc testflight review submit`); App Review and release stay Eric's.
- `pnpm builds auto` in the launchd job `nl.appelent.builds` has Eric's standing go for internal builds; it refuses everything else.
- No other arguments qualify (`--from`, guard overrides, EAS passthrough). `tests/auto-mode.test.mjs` pins them.

## Implementation

`node scripts/agent-settings.mjs` installs the guards.

From 4.3: opt into [environment and local Convex guards](agent-permissions/environment-guards.md).

## Verify

- Where `.claude/settings.json` exists, `check-project --strict` fails on a missing baseline rule, hook registration or file; warns on a stale copy.
- `cat .env.local` and `npx convex deploy` are refused; `pnpm verify` runs.
