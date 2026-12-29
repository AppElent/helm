---
type: standard
kind: capability
version: 1.2.0
applies_to: [web, mobile, backend]
description: Read when installing, checking or changing the irreversible guard for Codex or Antigravity, or before enabling another T3 provider.
---

# Codex and Antigravity guards

Supporting detail for [agent permissions](../agent-permissions.md#codex-and-other-t3-providers). [`tools/codex-guard.mjs`](https://github.com/AppElent/developer-home/blob/main/tools/codex-guard.mjs) and [`tools/antigravity-guard.mjs`](https://github.com/AppElent/developer-home/blob/main/tools/antigravity-guard.mjs) own the mechanics in their headers.

## Rules

- `pnpm codex-guard --apply` in `~/Developer/developer-home` writes `~/.codex` (or `$CODEX_HOME`):
  - `hooks.json`: separate `Bash` and MCP merge `PreToolUse` hooks running `irreversible-guard.mjs` from the developer-home main checkout with `--codex`, so a pull of `main` updates it. Codex rejects `ask` and then runs the command, so every ask becomes a deny. `onFailure: "block"` blocks on a missing `node` or a time-out; `includeWorkspaceRoots: true` makes the first workspace root stand in for the project. Other hooks stay as they are; only a Bash or merge hook running `irreversible-guard.mjs --codex` counts as ours, and `--apply` replaces a stale guard where it stands, since Codex keys trust by position.
  - `rules/appelent-deny.rules`: execpolicy `forbidden` rules for each `BASELINE_DENY` Bash rule that is a plain prefix, so those still fail without hooks. Do not edit it; `default.rules` stays Codex's own.
- Codex runs the hook only once trusted: Eric runs `codex` in Terminal (T3's CLI), then `/hooks`, PreToolUse, `t` on the guard. Not the ChatGPT app: its older Codex ignores `onFailure`, so the CLI sees `modified`. A changed hook needs trusting again. Agents never write its hash in `~/.codex/config.toml`.
- Changing the guard needs only a pull of developer-home `main`. Changing `BASELINE_DENY` or the hook settings needs `--apply`, trusting again and a new Codex session.
- `pnpm antigravity-guard --apply` writes the plugin `config/plugins/appelent-guard/` into each T3 profile under `~/.t3/userdata/providers/antigravity/*/` and `~/.gemini` (APP-1975). Its `PreToolUse` hook runs the main checkout's `irreversible-guard.mjs --antigravity` for commands, task input and MCP merges (eager names and `call_mcp_tool`); every ask becomes a deny. It is a plugin because T3 turns off Antigravity text generation when `config/hooks.json` has hooks. Start a new session after `--apply`.
- Codex and Antigravity have no read rules, so with `--codex` and `--antigravity` the guard refuses a command that names a `Read(...)` secret file as an argument, a flag value or a `<` redirect (`cat .env.local`, `source .env`, `node --env-file=.env x.js`, `git show HEAD:.env`), also through a symlink or a wildcard (APP-1979). `ls`, `test`, `rm`, `git status` and a search's pattern (`rg -F .env src`) pass. A file a program opens itself is not seen. Codex permission profiles can deny reads, but selecting one replaces the sandbox T3 sets per thread.
- Execpolicy matches whole words, so a script with a suffix (`pnpm mobile:update:production:ios`) is left to the hook, which denies any `:prod`/`:production` segment.
- Grok Build, OpenCode, Kiro, Pi, Muse and fx are disabled in T3 and unchecked; check one before enabling it.

| Provider | Pre-tool hook | Forbidden rules | Guarded |
| --- | --- | --- | --- |
| Claude | `PreToolUse` in `.claude/settings.json` | `permissions.deny` | Yes, per project |
| Codex | `PreToolUse` in `~/.codex/hooks.json` (deny only; runs once trusted) | execpolicy `forbidden` | Yes, from `pnpm codex-guard` |
| Antigravity (`agy`) | `PreToolUse` in a plugin's `hooks.json` (fails open on errors) | None found | Yes, from `pnpm antigravity-guard` |

From 1.1: reapply both installers, trust the new Codex merge hook and restart sessions. Rollback: restore the Codex hooks backup or remove the added merge handler before reapplying.

## Verify

- `pnpm codex-guard --check` exits 1 when either file differs from the toolkit or when Codex itself (`codex app-server`, `hooks/list`) does not load the guard for both matchers, trusted, enabled and synchronous, in home, the current folder and projects with a `.codex` folder.
- Antigravity lets a failing hook through, so `pnpm antigravity-guard` (check) runs the installed hook itself and reports changed files or a disabled plugin.
