---
type: runbook
description: Read when a check needs the real web or iOS app on dev, signed in, with live Linear data.
version: 1.2.0
---

# Live checks on dev

An agent checks Helm against real Linear data as the test identity, so Eric does
not have to. Use this when an acceptance criterion names a live sync, a Linear
write or a signed-in screen. For layout only, the demo data is enough: on the
web `pnpm screenshots`, on iOS a dev build with
`node scripts/run-mobile.mjs up --device <command> --lang nl --env EXPO_PUBLIC_HELM_DEMO=prompts`
(any scenario in `apps/mobile/src/data/fake-fixtures.ts`), which opens the
inbox without signing in. The `prompts` items open with
`helm-dev://item/it_prompt_k2p9x7` (plan), `…/it_prompt_q8m4b2` (permission)
and `…/it_prompt_t5r3w1` (answered in the terminal). Simulator rules are in [Mobile run](../standards/mobile-run.md).

## Prerequisites

- The worktree has its dev env files (`pnpm env:apply local --only file`).
- The change under test is on `main`, or it only touches the web or iOS client.
  Shared dev runs `main`'s Convex functions; never push a branch there for a check.
- The [one-time setup](#one-time-setup) is done. Signing in shows the test
  identity's own inbox.

## Project facts

| Fact | Value |
| --- | --- |
| Test identity | Clerk user `user_3MphqePts5yu1GwwvINSyuRVo2r` on the development instance `calm-cricket-82`. Look up its email address there. A new test address (APP-1569) is a new Clerk user, and APP-1569 replaces this id |
| Sign-in code | Clerk's fixed code for `+clerk_test` addresses, `424242`. No mail is sent |
| Backend | Shared dev, `patient-shrimp-973`. Staging and production use the production Convex: never sign in there |
| Web | `pnpm dev`, always `http://localhost:3000`: Linear's callback accepts no other local port |
| Linear team | `Helm test`, the only team this identity may read from or write to |
| Linear token | Acts as Eric, with `read,write` on the whole workspace |
| Server limit | `HELM_TEST_USER_LINEAR_TEAM` on shared dev, `<Clerk id>:<team id of Helm test>`. Helm then refuses this identity every source, sync, edit, comment and label outside `Helm test` |
| Sync | Every 5 minutes, and at once after a source is saved |

Helm confines the identity to `Helm test` while the server limit is set
(APP-1500): it saves and tests only sources of that team, sync pulls nothing
else, and each edit, comment or label first reads the issue's team from Linear.
The token itself still reaches the whole workspace, so keep to the
[limits](#limits) as well. Treat the test address as a credential: anyone who has
it can sign in on dev. Keep it out of the repo, PRs, issues and screenshots.

## Limits

- Read and write only data of team `Helm test`: its issues, labels, projects and
  other team data. Before each issue edit, check that the row's key starts with
  that team's key and not with `APP-`. Labels and projects have no such key:
  before changing one, check in Linear that it belongs to `Helm test`. Team APP's
  labels, such as its `Kind` labels, are the factory's: never rename or change them.
  Never rename or change the workspace labels either (`Blast radius`, `app:*`).
- Every source of this identity names the team `Helm test`. Never save one with
  another team or with no team, not even for a moment. Helm refuses it with the
  server limit set; a refusal you did not expect means the limit is missing:
  stop and tell Eric.
- Do not revoke or reconnect the Linear connection: only Eric can authorize it again.
- Do not add other connections or agents to this identity. The only device it
  may have is the simulator of an iOS check: signing in there registers it on its
  own. Never sign in on a real phone.
- Never change Eric's own account, sources or items to make a check pass.

## One-time setup

Do this in order, because anyone who knows the test address can sign in on dev
as this identity. (Any other account on the dev Clerk instance can sign in too,
but only to its own empty Helm: since APP-1946 there is no invite list.)

- First APP-1500 merges: Helm can confine the test identity to its team.
- Then APP-1569 makes a new test address. That changes the Clerk id in
  [Project facts](#project-facts), and so the id that steps 1 and 3 use.
  APP-1569 updates Project facts.
- Only then does Eric authorize Linear (step 4), after the server limit (step 3).

Eric does steps 1 to 4; an agent does the rest.

1. Look up the test identity's Clerk id in [Project facts](#project-facts):
   step 3 needs it. There is no invite list to add it to: since APP-1946 every
   signed-in account has its own Helm, so the limit in step 3 is what keeps this
   identity to its test team.
2. Create the Linear team `Helm test`.
3. Set the server limit: `helm-test-user-linear-team` in Infisical, environment
   `dev`, folder `/helm`, and the same value as `HELM_TEST_USER_LINEAR_TEAM` on
   shared dev: the Clerk id, a colon, and the team id of `Helm test` (Linear ›
   team settings, or the team's `id` in the API). Without a valid team id Helm
   refuses this identity every Linear call; a value without the colon refuses
   everyone.
4. On `http://localhost:3000`, sign in as the test identity, open Instellingen ›
   Verbindingen, add Linear and authorize it with Eric's Linear account.
5. In the test team, create a single-select label group `Kind` with `build` and
   `fix`. The `Kind` group of team APP is not shared; `Blast radius` and the
   `app:*` labels are, because they belong to the workspace.
6. Create a project `Helm test` in the team and three issues: two in the state the
   Triaged source reads and one in the state the Nieuw source reads.
7. Add two sources on the connection, both with Team `Helm test`: one into Nieuw,
   one into Triaged. Set Soort to `Kind`, Risico to `Blast radius` and App to Project.

## Steps

1. Start `pnpm dev` in the background. It needs port 3000; if another checkout
   holds it, wait for it to stop rather than stopping it yourself. Open
   `/sign-in`, enter the test address, then the code.
2. Open Instellingen › Verbindingen and confirm that every source names
   `Helm test`. If one does not, stop.
3. Create the issues the check needs in `Helm test`, titled `Live check APP-123`.
4. Run the check. The standing ones are [below](#standing-checks).
5. Take the screenshots the issue asks for, in light and dark, and check that they
   show neither the address nor issues from another team.
6. For iOS, open a simulator with T3's `device_open` and run
   `node scripts/run-mobile.mjs up --device <its agent-device command> --lang nl`,
   then its `backend` command ([mobile run](../standards/mobile-run.md)). Helm signs
   in with a code and has no password field, so `signin` fails: fill the address and
   the code with `ad`. The connection and sources belong to the identity, so they
   need no second setup.
7. [Clean up](#clean-up).

### Standing checks

| Issue | Do | Expect |
| --- | --- | --- |
| APP-1328 | Start `npx convex logs --success --history 5` in the background; it streams until you stop it. Reload the page (relaunch the app on iOS) so the session's catalog cache is empty, and do not open Nieuw or Triaged before the next step. Note the time, open Triaged, then switch to another section and back three times, all within 10 minutes and without another reload. Run web and iOS one after the other, and do not use Helm as Eric on dev meanwhile: the log shows every user's calls | One `sources:options` call per connection after that time, on web and on iOS. Ignore earlier calls: `--history` shows old ones, and the connection page (web) and the source form (both) load the catalog without the cache |
| APP-1323 | Answer "Klopt" on a Nieuw row, then open Beantwoord | The answer says "Verwerkt", and its line says that Nieuw and Triaged write fields directly in the issue. The same on iOS |
| APP-1277 | Change Soort and Prio on a Triaged row (long-press on iOS) | Linear shows both values, and the row keeps them after the next sync |
| APP-1277, failed edit | Load Triaged, rename the `fix` label of team `Helm test` in Linear (never team APP's `fix`: the factory uses it), then pick `fix` in Helm | The failed-edit message with "Opnieuw". Restore the name; "Opnieuw" then succeeds |
| APP-1277, App from Team | Set App to Team on the Triaged source | App is read-only on web and iOS. Set it back to Project |
| APP-1195 | Open an existing source, change the time rule and a label, and cancel. Then do it again, save and reopen | Cancel asks about unsaved changes. After saving, the form shows the saved values |

### Clean up

1. Put the two sources and the `Kind` labels of team `Helm test` back as the
   one-time setup has them. Check that the `fix` label of team `Helm test` has its
   name back; never touch team APP's `fix`, the factory uses it.
2. Cancel the `Live check` issues in Linear.
3. Sign out, stop `pnpm dev` and the log stream, and run
   `node scripts/run-mobile.mjs down`, then return the simulator with
   `device_close` (`shutdown: true`).

## Verify

- The issue or PR has the result per check, with screenshots or log lines.
- In Linear, the check changed issues in `Helm test` only.
- Close a check's Helm item only after the check passed.

## Troubleshooting

- Helm refuses a source or edit for `Helm test`: the server limit is missing or
  has the wrong team id (step 3). Eric's to fix.
- Linear refuses the callback: the app does not run on `http://localhost:3000`.
- The connection says it must be reconnected: ask Eric to authorize it again.
- A new issue does not show up: wait for the 5-minute sync, then check that its
  state and labels match the source.
