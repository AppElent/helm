---
type: standard
kind: capability
description: Read when changing a project's `.claude/settings.json` or hooks, adding an allow rule, when an agent command is blocked by the deny list, or before driving a simulator or emulator.
version: 3.4.0
applies_to: [web, mobile, backend]
---

# Agent permissions

Irreversible actions are hard-blocked for every agent in every project, in every permission mode, instead of left to prompt text or the auto mode classifier.

## Rules

- **The reversibility test.** "If an agent gets this wrong once, can we take it back?" If not, it belongs on the deny list, not in a prompt or a runbook line. Reversible actions (a branch, a PR, a local file, a preview OTA) stay in the normal permission flow.
- Each project's `.claude/settings.json` holds every rule in `BASELINE_DENY` from `scripts/lib/project/agent-permissions.mjs` (a toolkit script, synced into every project) under `permissions.deny`. Projects add their own deny rules next to it and never drop one. Deny wins over allow, so no allow rule can reopen a baseline rule.
- The baseline covers:
  - reading secrets: `.env` and `.env.*` (also `.env.example`; read `env.manifest.ts` for variable names), `.dev.vars*`, key and keystore files, `credentials.json`, and `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, `~/.convex`, `~/.expo`, `~/.netrc`, `~/.npmrc`;
  - recursive deletes of home, the filesystem root, or a parent folder;
  - force pushes and deletes of `main` or `master`;
  - `convex deploy` and Convex commands with `--prod`;
  - `eas submit`, `--auto-submit`, production `eas build`, and production `eas update`;
  - `wrangler deploy` without a non-production `--env`;
  - the package scripts that deploy or ship (`deploy`, `deploy:prod*`, `ship:production`, `mobile:update:production`).
- Deny rules match the command as written, so `sh -c '…'`, `npx eas-cli submit` or `git -C x push -f` slip past them. A `PreToolUse` hook, [`irreversible-guard.mjs`](agent-permissions/irreversible-guard.mjs) in `.claude/hooks/`, registered as `node "$CLAUDE_PROJECT_DIR/.claude/hooks/irreversible-guard.mjs"` with matcher `Bash`, closes that gap. It reads every command in a Bash call (also inside `sh -c`, `eval`, `$(…)`, backticks, `if`/`for`/`{ }` blocks, `sh <<EOF` scripts, `bash <<<` here-strings and wrappers such as `timeout`, `env`, `sudo`, `npx`, `pnpm exec`; other heredoc bodies are data, so a commit message may name a denied command) and denies the same actions in any spelling, plus: recursive `rm` outside the project, its `additionalDirectories` and the temp folders; `eas build` without `--profile` (EAS builds `production` by default); `wrangler secret`/`versions deploy`/`rollback` on production; and any `deploy`/`ship` script except `:dev`, or any script ending in `:prod`/`:production`. It also denies, without a matching deny rule: `npm`/`pnpm`/`yarn`/`bun publish` (except `--dry-run`); `eas workflow:run`; `wrangler pages deploy` without a preview `--branch`, Pages secrets and deletes; remote D1 writes (`d1 execute` or `d1 migrations apply` with `--remote`, `d1 delete`, `d1 time-travel restore`) without a non-production `--env`; `git clean -x`/`-X`, which deletes ignored `.env` files; and `find … -delete` or `find … -exec rm` outside the project, or on a project root without a name or path filter. `deploy:preview` and `deploy:staging` stay denied: in our apps they run `--auto-submit` or deploy shared staging Convex. A shell that reads its script from a pipe is checked when the pipe comes from `echo`, `printf` or a heredoc, and gets a prompt otherwise (`curl … | sh`). A shell reading a script file (`bash < script.sh`) has that file checked, and gets a prompt when it cannot read it. An interpreter that reads its program from a pipe (`curl … | node`, `| python3`, `| perl`) gets a prompt unless the pipe comes from `echo`, `printf` or a heredoc, the same as `node -e`. Words `xargs` reads from stdin count as unresolvable targets, so `find … | xargs rm -rf` gets a prompt. A command name built by substitution (`$(echo eas) submit`, `$CMD -rf /`) gets a prompt when its arguments would be denied for any guarded program. A recursive `rm` whose target is a shell variable or substitution (`rm -rf "$S/dh"`, `rm -rf "$(mktemp -d)"`) is denied with the way out in the reason (leave a `mktemp -d` folder in place, or name the literal path), since nobody answers a prompt in an unattended run. The guard sees words after quote removal, so a quoted literal `$` in a file name (`rm -rf '/tmp/a$b'`) is denied too, also in an interactive session. A force push whose branch it cannot resolve (`$B`, `$(…)`) or another `rm` target it cannot resolve (also brace expansions such as `{a,b}`, and relative targets after a `cd` it cannot place, such as one under `CDPATH` or in a command with `( … )`) gets a prompt. A `cd` into a folder that a `mkdir` earlier in the same call creates counts as a successful `cd`. A refspec-less force push also follows the saved `push.default`. Every other command exits the hook silently and keeps the normal flow.
- A question in T3 blocks its thread until someone opens T3, so a turn no person started never asks one (Eric, 15 Dec 2026, APP-1921). A `PreToolUse` hook, [`unattended-question-guard.mjs`](agent-permissions/unattended-question-guard.mjs) in `.claude/hooks/`, registered as `node "$CLAUDE_PROJECT_DIR/.claude/hooks/unattended-question-guard.mjs"` with matcher `AskUserQuestion`, denies the question tool when the session's latest prompt came from T3 Code itself: a message from another agent (factory owner and triage briefs, operator wakes), a scheduled task, a message through T3's tools, a delegated task or a pull-request update, also when a T3 context handoff quotes such a prompt. It reads that prompt from the end of the transcript and skips harness entries such as skill bodies, tool results, task notifications, `/compact` and compaction summaries. `FACTORY_UNATTENDED=1` in the environment denies it regardless. The deny reason tells the agent to pick the default where developer-home `RUNBOOK.md` § Decisions allows one, and otherwise to ask in Helm with `post_item` and end the turn. Prompts Eric types carry no T3 marker, so his sessions keep the question tool, also in a thread an agent started once he replies there while it is idle (a reply queued during an agent turn is not seen). Without a readable transcript the call keeps the normal flow.
- A `Stop` hook, [`stop-checks.mjs`](verification/stop-checks.mjs), keeps a session from ending while lint, types or tests fail on its changes; see [verification](verification.md#stop-hook).
- The deny list and the hook go together; add both or neither. They sit next to the [Convex local guard](convex.md) and the [env guard](environments.md), which keep their own allow rules safe.
- An approved irreversible step never runs through an agent: it runs in its CI workflow (merge to `main`, the gated production OTA job) or Eric runs it himself, in his terminal or with `!` in Claude Code. Do not add an allow rule or a hook exception to let an agent run it.
- A new irreversible command (a new CLI, a new deploy script) goes into `BASELINE_DENY` and the hook in developer-home first, then into each project with the next toolkit sync.

## Fairway (golf-app) dev Convex push

Eric, 21 Nov 2026 (APP-457): agents may push Convex functions to golf-app's **dev** deployment only, using `convex dev --once` with **no deploy key**. That is the official no-deploy-key dev path; it cannot reach production. Production Convex (`convex deploy`, `--prod`, a `prod:` deployment or a deploy key) stays on the deny list and in `hard_deny`.

- After a merge that changes the backend, golf-app's **Convex dev** CI workflow (`.github/workflows/convex-dev.yml`) pushes `main`'s functions to the dev deployment; check that run instead of pushing by hand. Use the manual push below only as the fallback, when that run failed or dev must catch up with `main` by hand.
- Run the manual push from an up-to-date `golf-app` checkout of `main` (or a worktree of current `main`), with `CONVEX_DEPLOY_KEY` unset and `CONVEX_DEPLOYMENT` set only to that project's configured **dev** deployment (`dev:…` from the repo env, never a `prod:` value):

  `env -u CONVEX_DEPLOY_KEY CONVEX_DEPLOYMENT=dev:<golf-app-dev> pnpm exec convex dev --once`

- Then verify with a read-only `convex function-spec` on the same `dev:` deployment, still without a deploy key. Do not print secrets, deploy keys, or the contents of `~/.convex`.
- This allowance is golf-app's dev deployment only. Other AppElent apps still need their own explicit go before an agent pushes Convex, even to a `dev:` deployment.
- Do not add a hook exception, an allow rule that shadows `BASELINE_DENY`, or a deploy-key path to make this work.

## Driving simulators unattended

Eric, 18 Nov 2026: agents must drive simulators without Eric at the Mac.

- **Lease simulators from Simlock through T3**: `device_open` on the Simlock host, then drive the device only with the `agent-device` command it returns, directly or through [`scripts/run-mobile.mjs`](mobile-run.md). Eric can watch it in T3's Device panel, and the lease needs no prompt from him. Return it with `device_close` (`shutdown: true`).
- **Never use the Claude desktop app's iOS Simulator tool** (`mcp__Claude_Code_iOS_Simulator__control`) or computer use on the Simulator app. The desktop app asks Eric to approve each simulator by UDID. Agent simulators get a new UDID for every task, so every thread raised a new prompt. An unanswered prompt blocks retries for a while, and a declined one blocks that device for good.
- Never run `xcrun simctl`, Maestro or a plain `agent-device` on a Simlock simulator; they cannot see its device set. The one exception is store screenshots, which still claim Xcode simulators with `~/.agents/bin/sim` ([mobile run](mobile-run.md#store-screenshots)).
- Wait with a polling command (`agent-device wait`), not with `sleep`, which the harness blocks.

### Auto mode on the Mac

Remote Control and T3 sessions on the Mac run in auto mode, often from `~/Developer`, which has no project settings: there the project deny list and guard hooks do not load, and only the auto mode classifier stands between an agent and an action. By default the classifier trusts only the folder and repository a session started in, so it blocked routine work such as pushing a branch in a sibling repository, and it flagged simulator taps on "Delete" in a dev build and `simctl delete` inside a compound command.

`autoMode` is only read from user settings (`~/.claude/settings.json`) or managed settings, never from a project's `.claude/settings.json`. Eric's user settings carry the entries in [`auto-mode.json`](agent-permissions/auto-mode.json) (approved by Eric, APP-229):

- **environment** names what is trusted and why: the AppElent GitHub repositories, `~/Developer` with its worktrees and agent folders, the services we use (GitHub, Convex, Expo/EAS, Linear, Sentry, Clerk, Cloudflare, Notion, UptimeRobot) and their domains. It also names what is sensitive: production targets and the secret files on the deny list.
- **allow** marks routine work as expected: pushing branches, updating pull requests, and merging reviewed, CI-green pull requests of any risk tier to `main` (via `pull_request_merge` or `gh pr merge --squash`) in any AppElent repository when `RUNBOOK.md` authorizes Full send or Eric approved that exact commit in Helm; read-only cross-provider code reviews (without secrets); worktree cleanup; development and preview releases (including the golf-app dev-only `convex dev --once` path above); Linear and Sentry tracking one issue at a time; and simulator testing in `.dev` builds (including claimed watchOS and tvOS simulators via `xcrun simctl` where T3's device tool is unavailable). Each entry names what it leaves out: `--admin` or failing-CI merges, merges with a card reason under `RUNBOOK.md` § Policy without Helm approval, sharing secrets, `git worktree remove --force` and glob deletes, bulk changes in Linear and Sentry, `simctl delete all`, `erase all` and `delete unavailable`, and data in the `.preview` app, which runs on production data.
- **hard_deny** repeats the never-do list for sessions where the project deny list does not load: production deploys (every `convex deploy`, since with no flags it targets production), store submissions and production OTA outside the gated job (also `eas update --auto` or without an explicit `--channel`), and reading secrets.

Every list starts with `"$defaults"`, so the built-in rules stay. Change the entries in `auto-mode.json` first, then Eric runs `pnpm auto-mode diff` and `pnpm auto-mode apply` in `~/Developer/developer-home`; `apply` backs up the file, adds missing entries and removes the old wordings listed under `retired`. Rewording an entry therefore means moving its old text to `retired` in the same change; `apply` only adds the text it does not know. An agent does not edit Eric's user settings itself: the classifier blocks that as undermining oversight, also after a card approval. Check the result with `claude auto-mode config` and `claude auto-mode critique`.

These entries do not loosen the deny list or the guard hooks.

### Codex and other T3 providers

Codex and the other providers T3 runs do not read `.claude/settings.json`, so neither the deny list nor the guard hooks reach them there. Codex gets the guard from `~/.codex` (or `$CODEX_HOME` when set) instead (APP-1890), written by `pnpm codex-guard --apply` in `~/Developer/developer-home` from the toolkit:

- `~/.codex/hooks.json` gets one `Bash` `PreToolUse` hook that runs `irreversible-guard.mjs` from the developer-home main checkout with `--codex`, so a pull of `main` updates it and there is no copy to drift. Codex sends every shell command to it as `Bash` with the same input as Claude Code. Codex rejects an `ask` answer and then runs the command, so in Codex mode every case that asks in Claude Code is denied, with the reason. The hook has `onFailure: "block"`, so a missing `node` or a time-out blocks the command instead of letting it through, and `includeWorkspaceRoots: true`, so the first workspace root stands in for the project. Other hooks in the file stay as they are; only a `Bash` hook running `irreversible-guard.mjs --codex` counts as ours.
- `~/.codex/rules/appelent-deny.rules` holds execpolicy `forbidden` rules for each `BASELINE_DENY` Bash rule that is a plain prefix (`convex deploy*`, `eas submit*`, `pnpm ship:production*`), so those still fail if hooks do not run. Exact rules and rules with a wildcard inside stay with the hook: a prefix rule would deny more than the deny list. Do not edit the file; `default.rules` stays Codex's own.
- Codex runs a user hook only after it is trusted: Eric opens Codex, runs `/hooks`, opens PreToolUse and presses `t` on the guard. Codex stores a hash of the hook in `~/.codex/config.toml` under `[hooks.state]`; a changed hook needs trusting again. Agents never write that file.

`pnpm codex-guard` (also `--check`) exits 1 when either file differs from the toolkit, or when Codex itself does not run the guard: it asks `codex app-server` (`hooks/list`) for home, the current folder and each `~/Developer` project with its own `.codex` folder, and wants the guard loaded from `hooks.json` as a synchronous `Bash` hook, enabled and trusted in each. So a guard that is untrusted, modified since it was trusted or disabled, a `hooks.json` Codex rejects, `[features] hooks = false` (also in a project), or no `codex` on PATH all count. `--apply` replaces a stale guard where it stands, also inside a shared group, because Codex keys trust by position and moving it would untrust the hooks after it; only a duplicate guard is removed. Start a new Codex session afterwards. Changing the guard only needs a pull of developer-home `main`; changing `BASELINE_DENY` or the hook settings needs `--apply` and trusting again.

Codex is not yet guarded against reading secrets (the `Read(...)` rules), and execpolicy misses a script name with a suffix after a denied prefix (`pnpm mobile:update:production:ios`): APP-1979.

What each provider in use supports (22 Dec 2026):

| Provider | Pre-tool hook | Forbidden rules | Guarded |
| --- | --- | --- | --- |
| Claude | `PreToolUse` in `.claude/settings.json` | `permissions.deny` | Yes, per project |
| Codex | `PreToolUse` in `~/.codex/hooks.json` (`deny` only, no `ask`; runs once trusted) | execpolicy `forbidden` in `~/.codex/rules/*.rules` | Yes, from `pnpm codex-guard` |
| Antigravity (`agy`) | `PreToolUse` in a plugin's `hooks.json`, answering `{"decision": "deny"}` | None found: its config holds only `globalPermissionGrants.allow` | No: APP-1975 |

Grok Build, OpenCode, Kiro, Pi, Muse and fx are disabled in T3 and were not checked; check one before enabling it.

### Store builds on the Mac

- Run local iOS builds from `~/Developer/developer-home` for workouts, golf-app, gather, games or helm. Update the app's clean main checkout with `git pull --ff-only` and `pnpm install --frozen-lockfile`. Keep the behind-main and Convex drift checks enabled.
- After Eric applies the rules, agents may run exactly `pnpm builds build <app> preview-internal ios` or `pnpm builds build <app> preview ios` where that profile still exists. Only the optional `caffeinate -i` prefix is covered. Check [the daily cap](mobile-distribution.md#rules) first. If the count is unknown or full, wait or ask Eric. Only Eric uses `--over-cap`.
- Get Eric's explicit approval for each production build and each submission. The store commands are `pnpm builds build <app> production ios` with or without `--submit`, and the existing `pnpm builds build <app> preview ios --submit` for older projects. TestFlight takes production. App Review and release stay with Eric.
- Keep the exact commands in developer-home's project settings and the same exceptions in the auto-mode allow and hard deny lists. Wildcards also match spaces and flags. No other arguments qualify, including `--from`, guard overrides and EAS passthrough arguments.
- If Apple requires interactive login, send Eric one Helm hand-item with the [exact Terminal command](mobile-distribution.md#implementation).

From 3.0 or earlier: Eric runs `pnpm auto-mode diff`, then `pnpm auto-mode apply` on current developer-home main. Check the diff is empty afterwards. Until applied, ask for approval per preview build. Agents never edit installed settings.

### Internal builds on the Mac

Eric gave a standing go (9 Dec 2026, APP-1389) for internal iOS builds by the launchd job `nl.appelent.builds`: `pnpm builds auto`, every 6 hours, rebuilds `preview-internal` and `development` when the runtime fingerprint of `origin/main` changed, and seeds the `preview` channel ([mobile distribution](mobile-distribution.md)). The go covers that command only. `auto` refuses every other profile, Android, `--submit`, `--allow-convex-drift`, `--allow-behind` and passthrough arguments, and a test in developer-home holds it to that. Production builds still need his go per build, as above. The job runs outside an agent session, so it needs no allow rule.

### TestFlight Beta App Review

Eric approved (27 Nov 2026, APP-488) that an agent submits a build that is already on TestFlight for Beta App Review with `asc testflight review submit`, so external testers can install it. The `allow` entry in `auto-mode.json` covers that one command; App Store submissions, pricing and availability stay blocked, and the store-submission `hard_deny` entry says Beta App Review is not App Review.

## Implementation

1. Copy `docs/standards/agent-permissions/irreversible-guard.mjs` to `.claude/hooks/irreversible-guard.mjs`.
2. Copy `docs/standards/agent-permissions/unattended-question-guard.mjs` to `.claude/hooks/unattended-question-guard.mjs`.
3. In `.claude/settings.json`, add every `BASELINE_DENY` rule to `permissions.deny`, and register under `hooks.PreToolUse` the irreversible guard with matcher `Bash` and the question guard with matcher `AskUserQuestion`.

## Verify

- `node scripts/check-project.mjs --strict` (part of CI) fails when a baseline rule, either hook registration or either hook file is missing, and warns when `.claude/hooks/irreversible-guard.mjs` or `.claude/hooks/unattended-question-guard.mjs` differs from the distributed copy.
- In a Claude Code session in the project, `cat .env.local` and `npx convex deploy` are refused, while `pnpm verify` and `CONVEX_AGENT_MODE=anonymous npx convex dev --once` still run. In golf-app, the approved dev push (`env -u CONVEX_DEPLOY_KEY CONVEX_DEPLOYMENT=dev:<golf-app-dev> pnpm exec convex dev --once`) is also allowed; a `prod:` deployment or a deploy key is not.
