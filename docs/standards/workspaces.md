---
type: standard
kind: platform
description: Read when creating, preparing, or cleaning a worktree and its backend resources.
version: 4.0.0
applies_to: [all]
---

# Workspaces

One script prepares every worktree the same way and cleans up what it created.

## Rules

- The editor's worktree setup hook runs `node scripts/workspace.mjs prepare --editor
  <host>` from the new worktree. No other setup script, and no copying of another
  checkout's dotenv files, `.dev.vars`, or deployment keys (`.worktreeinclude` lists no
  `.env*`).
- **Default:** `backend.mode: "none"`. Prepare writes local files from Infisical
  (`env apply local --only file`), so every worktree uses the dev deployment named in
  Infisical `dev`. Its data and functions are shared: use throwaway accounts for
  destructive checks, and push backend changes from a `local` or `cloud` worktree.
- `local` selects the project's local Convex deployment (`<project>:local`) for
  offline work or isolation without a cloud deployment. Prepare does not start it:
  start `convex dev` as a separate editor action (next free port from 3210). With no
  backend listening, prepare finishes `ready` with a
  `workspace.backend-environment.deferred` warning; start the backend and rerun
  prepare with the same options (only that step runs). That rerun, or a resume after a
  failure, stops with `workspace.resume.drift` on a hand edit of a generated file
  instead of adopting it; changed deployment selectors alone pass, since `convex dev`
  may rewrite the URL, and an accepted rewrite reruns the client outputs. A fully
  `ready` workspace refuses any changed generated file: `clean` first.
  `clean` and `gc --apply` only release a local deployment's ledger entry; the
  backend itself stays.
- Use `cloud` (policy `backend.mode`, or `prepare --backend cloud` for one worktree,
  with a `team:project` and a finite `expiration`) when a change needs its own
  backend: schema migrations, seeds, destructive data work. The script provisions,
  seeds and records it for cleanup.
  Each costs one deployment of the team quota, so `prepare` first reconciles this
  repository's workspaces whose checkout is gone. A quota refusal
  (`DeploymentQuotaReached`) creates nothing; the ledger records it absent, so `clean`
  finishes at once.
- Cleanup removes only what the ledger owns: scoped credentials, unchanged generated
  files, and the cloud deployments it created. `clean` and `gc --apply` delete an
  owned deployment through the Convex Management API only after its reference still
  selects the recorded deployment and the API reports it as a non-default dev
  deployment with that reference; otherwise it waits for its expiry. Modified or
  unowned files stay; the checkout is never deleted. A failed cleanup is outstanding
  work, not permission to erase the ledger.
- A finished branch does not keep its cloud deployment until expiry: the Mac's daily
  worktree cleanup (`pnpm worktrees --apply` in developer-home) runs `clean` for a
  worktree whose branch has pull requests, none open, when nothing but its ledger
  keeps it. A worktree with an open pull request, or none yet, keeps it.
- `env apply` never overwrites an output file it did not generate. Prepare replaces
  one that holds only what the Convex CLI writes (its comment and deployment
  selectors); for any other, the failure names the file to move aside.
- Provider commands drop inherited deployment selectors and credentials and run from
  a staging directory. Keep Convex selectors out of any unmanaged `.env` a package
  script could load.
- After a successful `clean`, `prepare` starts over and accepts a changed policy;
  after an interrupted `clean`, finish `clean` first. A failed `prepare` names the
  step and one credential-scrubbed line of output.
- Never reclaim a lock because it is old: confirm no operation is active first.
- Persistent processes (Convex, web, Metro) run as separate editor actions, not in
  setup. Physical devices need a device-reachable backend URL, not loopback.

## Implementation

[Setup](workspaces/setup.md): the `appelent.json` policy, editor hooks, the saved
T3 Code action every T3 project needs, and [checks](workspaces/setup.md#verify).
