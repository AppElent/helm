---
type: standard
kind: platform
version: 1.0.0
applies_to: [all]
description: One-time steps to add the workspace policy, point editor hooks at the workspace script, and save the T3 Code prepare action.
---

# Workspace setup

Steps for the [workspaces standard](../workspaces.md).

## Policy and hooks

1. Add the `workspace` policy to `appelent.json` ([example](examples/appelent.json)):

   | Key | Purpose |
   | --- | --- |
   | `schemaVersion` | Always `1`. |
   | `workspace.backend` | `mode`, `project`, `expiration`, `scopedCredential`, `push`. |
   | `workspace.install`, `buildScripts`, `seedScript` | Install and build before the environment step; seed a new backend. |
   | `workspace.outputs` | Generated files and the mobile URL name. |
   | `workspace.ports` | Web and Metro ports. |
   | `envManifest` | Manifest path; defaults to `env.manifest.ts`. |

2. Point the editor's setup hook at the script; configure cleanup before checkout
   removal where the editor supports it. Configure editors without a hook API through
   their own settings; never invent a repository config file for them.

   ```sh
   node scripts/workspace.mjs prepare --editor t3 --dry-run
   node scripts/workspace.mjs prepare --editor t3
   node scripts/workspace.mjs clean
   node scripts/workspace.mjs gc --dry-run
   node scripts/workspace.mjs gc --apply
   ```

The script needs only Node built-ins and the authenticated provider CLIs, so it runs
before dependencies are installed. State and ledgers live in the operating system's
application state directory, outside the checkout, and never hold secret values.

## T3 Code

T3 runs only the actions saved on its project. It never runs `t3.json` by itself:
that file is only what "Import from t3.json" copies. So for every new T3 project, save
the action once, in the project settings or with `t3_project_update`:

| Field | Value |
| --- | --- |
| Name | `Prepare worktree` |
| Command | the line below |
| Run on worktree create | on |
| Async | off, so the files exist before the agent starts |

```sh
node scripts/workspace.mjs prepare --editor t3 --backend none --seed false || true
```

- `--backend none` keeps triage and review threads from each creating a cloud
  deployment when the policy says `cloud`. `--seed false` goes with it: a policy with a
  `seedScript` otherwise fails, because a seed needs its own backend.
- `|| true` lets the thread start when prepare fails, for example with Infisical signed
  out. T3 ends a thread whose setup action exits non-zero before the agent runs. The
  agent checks that the files exist and runs `env:apply local --only file` itself.
- An imported action has only what `t3.json` says: compare its command with the line above.
- A worktree that needs its own backend runs `clean`, then `prepare --backend cloud`.

## Hazards

- When routing values into a running local backend fails, the error names the port
  and the process that holds it.
- Ledgers written before 3.4 have no selector-free digest, so a deferred rerun treats
  any change to a generated file, selectors included, as drift; `clean` and `prepare`
  again to clear it.

## Verify

- A new worktree has `.env.local` (and the mobile file) marked as generated, without
  any manual copy. In T3 Code, check it in a thread started in a new worktree.
- `prepare` resumes after an interrupted run; `clean` then leaves no owned files, and
  `gc --dry-run` reports nothing outstanding.
- With `cloud`: the worktree's Convex URL differs from the dev deployment, and the
  deployment is deleted after `clean` (or after `gc --apply` once the worktree is
  removed).
