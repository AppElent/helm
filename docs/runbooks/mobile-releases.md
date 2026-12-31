---
type: runbook
description: Read when making a store release, or when publishing, hotfixing or rolling back a production app update.
version: 2.0.0
---

# Mobile releases

How Helm's iPhone app reaches production. The rules are in
[Releases](../standards/releases.md); building and installing is in
[Mobile distribution](../standards/mobile-distribution.md).

## Daily production update

[Mobile Update (production)](../../.github/workflows/mobile-update-production.yml)
runs every morning without anyone's yes. Its summary says what it published, or
why it published nothing:

| Summary | Meaning |
| --- | --- |
| Skipped: no `preview` update has soaked | Nothing on `preview` is 24 hours old, or `preview` was rolled back |
| Production, or the newest store build, already has it | Nothing new soaked |
| Nothing the app bundles changed | Only web, backend or docs changed since `ota-production` |
| The production backend does not have it yet | The production deploy of that commit failed; fix it or redeploy `main` |
| Production runs hotfix … | [Say that `main` has the fix](#hotfix-branch) |
| Native change, store build due | No build or update on `production` has this fingerprint. Make a [store release](#store-release) |
| `EXPO_TOKEN` or `SENTRY_AUTH_TOKEN` is missing | Run `pnpm env:apply production --only github` |

Until the first production build exists, every run ends in one of these. From
that build on, including one that is only on TestFlight, the job publishes to it.

## Store release

Only when Eric decides to ship. Building and submitting each need his yes.

1. Check that `apps/mobile/fingerprint.config.js` still has
   `SourceSkips.ExpoConfigVersions`. Without it, the version bump cuts installed
   builds off from updates.
2. Open a pull request titled `chore(release): Helm <version>` that only bumps
   `expo.version` in `apps/mobile/app.json`. Use the next `MINOR` after the newest
   `v` tag (`git tag --list 'v*' --sort=-version:refname`). With no `v` tag yet,
   use the next `MINOR` after `expo.version`: `0.1.0` becomes `0.2.0`.
3. Tag the merge commit `v<version>` and push the tag, before building. The daily
   update skips everything up to the newest `v` tag; without the tag it can put
   older JavaScript on the new build.
4. Build that commit and test it on TestFlight. The build that was tested is the
   one to release.

## Hotfix branch

Only when production needs a JavaScript fix while `main` has changed natively, so
an update from `main` no longer fits the store build. In every other case, fix
`main` and let the daily update ship it.

1. Run `git fetch origin '+refs/tags/*:refs/tags/*'`: CI moves `ota-production`,
   and a plain fetch keeps your old one. Then cut the branch from the store
   build's tag, for version 0.2.0: `git switch -c release/0.2.0 v0.2.0`. If production already runs an update for
   that build (`ota-production` contains `v0.2.0`, and the daily job published it
   before the native change), start from `ota-production` instead, or the hotfix
   undoes that update.
2. Commit the fix and push the branch. It may not change `convex/`: only `main`
   deploys the backend.
3. Get Eric's yes for the exact commit at the branch head.
4. Run the workflow from `main` with that branch and commit:

   ```sh
   gh workflow run mobile-update-production.yml --ref main -f ref=release/0.2.0 -f sha=<full commit>
   ```

   It skips the soak and the check that the commit is on `main`. It still checks
   the backend and the fingerprint, and the run fails when one does not fit.
   `-f force=true` skips the fingerprint check, and needs Eric's yes for that.
5. Check Sentry for the new release.
6. Port the fix to `main`. In the same pull request, put the published commit,
   the full 40 characters and nothing else, in `.github/landed-production-hotfix`.
   Until a soaked commit has that file, the daily update publishes nothing: it
   cannot see that `main` has the fix, and would otherwise remove it from phones.
7. Delete the release branch. `ota-production` keeps the commit.

## Roll back

1. Stop the daily update, so it does not publish over the rollback:
   `gh workflow disable mobile-update-production.yml`.
2. With Eric's yes, run this in `apps/mobile`, with the group ID of the bad update
   from `pnpm exec eas update:list --branch production --non-interactive`:
   `pnpm exec eas update:rollback <group id> --platform ios --non-interactive`.
3. Fix `main`. Once the fix has been on `preview` for 24 hours, run
   `gh workflow enable mobile-update-production.yml`.

Do the same after rolling back `preview` to an earlier update: the rolled-back
commit still counts as soaked.

## When a run fails after publishing

The update is live, so never rerun the job; a rerun publishes again.

The `publish` job installs dependencies with a read-only token and never moves
the tag. After it finishes, the separate `tag` job, without dependencies, moves
`ota-production` only when GitHub's record of the same attempt shows every
gate, the publish and the receipt upload succeeded, and the preserved receipt
names this run, attempt, platform and tag and matches, commit and lease alike,
the selection record (`ota-selection-ios-<run>-<attempt>`) the publisher
preserved before the candidate's code ran. A daily commit must be on `main`;
a hotfix must be the approved `sha` (any case). It uses the receipt's lease, so
a cancelled or lost publisher still gets its tag, and a failed gate, skipped
publish, stale attempt or mismatch leaves the tag unchanged. Rerunning only the
`tag` job starts a new attempt, which refuses the earlier receipt.

- **`ota-production` did not move** (the `tag` job failed or did not run): [reconcile the publication](#recover-a-production-publication)
  before the next morning, or the daily update may replace a hotfix.
- **Source maps did not upload:** the published bundle is gone with the runner.
  Stack traces of this update stay minified; the next update has maps again.

## Recover a production publication

Never rerun a publish to repair a tag or maps. The next daily run can
republish if the tag is stale. With Eric's approval, pause an enabled schedule
with `gh workflow disable mobile-update-production.yml`. Check for queued
and active runs too. Stop and reconcile any overlapping releases first.

Compare the latest production EAS group, platform, message, commit and time
with the GitHub candidate. Check the gates and successful EAS step in that
exact run attempt. Set `run`, `attempt` and `platform` from GitHub and `tag`
to `ota-production`. Download the receipt into a fresh directory.

```sh
dir=$(mktemp -d)
gh run download "$run" -n "ota-production-$platform-$run-$attempt" -D "$dir"
cat "$dir/publication.txt"
git ls-remote --refs origin "refs/tags/$tag"
```

The single line is `repository:run ID:attempt:production:platform:commit:tag:previous`.
Verify every field independently. Never execute it or treat it as approval.
A missing receipt does not prove publication failed. If the receipt or original
lease is unavailable, the gates are uncertain, or EAS disagrees, stop and
escalate to Eric. Never substitute today's tag for the original lease.

If the remote already matches the published commit, leave it. If it changed
since checkout, stop and reconcile the newer release. Otherwise get Eric's
approval for a tag-only repair. Set `commit` to the verified full SHA and
`previous` to the original tag SHA (empty only for a confirmed absent tag).

```sh
ref="refs/tags/$tag"
git push --force-with-lease="$ref:$previous" origin "$commit:$ref"
git ls-remote --refs origin "$ref"
```

Confirm the remote now matches before restoring a schedule you paused with
`gh workflow enable mobile-update-production.yml`. A failed artifact upload
skips maps even if the tag moved. Never rebuild a bundle to retry maps.
