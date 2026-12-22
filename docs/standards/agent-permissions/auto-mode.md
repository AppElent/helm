---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, mobile, backend]
description: Read when changing or applying the auto mode entries in auto-mode.json on Eric's Mac.
---

# Auto mode setup

Supporting detail for [agent permissions](../agent-permissions.md#auto-mode-on-the-mac).

`autoMode` is read only from user settings (`~/.claude/settings.json`) or managed settings, never from a project's `.claude/settings.json`. By default the classifier trusts only the folder and repository a session started in, so it blocked pushing a branch in a sibling repository and simulator taps on "Delete" in a dev build.

## Rules

- Every list in [`auto-mode.json`](auto-mode.json) starts with `"$defaults"`, so the built-in rules stay.
- **environment** names what is trusted (the AppElent repositories, `~/Developer` with its worktrees, the services we use and their domains) and what is sensitive (production targets, the secret files on the deny list).
- **allow** marks routine work as expected, and each entry names what it leaves out: `--admin` or failing-CI merges, merges with a card reason under `RUNBOOK.md` § Policy without Helm approval, sharing secrets, `git worktree remove --force` and glob deletes, bulk Linear and Sentry changes, `simctl delete all`, `erase all` and `delete unavailable`, and data in the `.preview` app, which runs on production data.
- The allow list covers Beta App Review of a build already on TestFlight (`asc testflight review submit`) only; App Store submissions, pricing and availability stay blocked, and the store-submission `hard_deny` entry says Beta App Review is not App Review.
- **hard_deny** repeats the never-do list for sessions where the project deny list does not load: production deploys (every `convex deploy`, since with no flags it targets production), store submissions and production OTA outside the gated job (also `eas update --auto` or without an explicit `--channel`), and reading secrets.
- Rewording an entry moves its old text to `retired` in the same change: `apply` only adds text it does not know and removes only `retired` wordings.
- Until Eric has applied the current entries, ask for approval per preview build.

## Apply

1. Change `auto-mode.json` in developer-home through a PR.
2. Eric runs `pnpm auto-mode diff`, then `pnpm auto-mode apply`, in `~/Developer/developer-home` on current `main`. `apply` backs up the file first.
3. Check that the diff is now empty, then run `claude auto-mode config` and `claude auto-mode critique`.

## Verify

- `tests/auto-mode.test.mjs` checks `"$defaults"`, the store-build commands (five apps, no wildcard), the `hard_deny` Convex and `eas update` wording, that allow entries name their exclusions, and that replaced wordings are retired.
