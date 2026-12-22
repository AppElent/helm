---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, mobile, backend]
description: Rules the Dependabot blast-radius labeler implements; read before changing its template.
---

# Blast-radius labeler

Rules for the [dependency updates standard](../dependency-updates.md). The [labeler template](templates/dependabot-blast-radius.yml) implements them and holds nothing app-specific, so apps copy it unchanged.

## Rules

- `blast-radius:low` only when every entry in `dependabot/fetch-metadata`'s `updated-dependencies-json` is a patch (`version-update:semver-patch`). fetch-metadata's own `update-type` skips empty types, so a group of a patch and an unknown update reports a patch; the template checks each entry instead.
- Minor, major, empty, unknown, or missing update types get `blast-radius:med`, for one entry of a group too, as does a failed metadata step.
- GitHub Actions updates, and any PR that changes a file under `.github/`, get `blast-radius:med`, even for a patch.
- Labels are read from the API just before the edit, never from the event payload, so a label set while the run waited counts. An existing `blast-radius:high` is never lowered or joined. Otherwise every run (opened, reopened, synchronize) sets `low` or `med` and removes the other.
- Concurrency is one group per PR with `cancel-in-progress: false`. Cancelling would let a push to the PR stop the run that labels the previous push; queued, the newest push's run always runs last and labels the PR's final state.
- A blast-radius label removed by hand comes back only on the next Dependabot push (or a close and reopen); the workflow does not react to label edits.
- The workflow creates no labels and fails when one is missing; create them with [setup](setup.md) step 3.
- The job runs only for `dependabot[bot]` PRs (by author, so a person's push still relabels), on a plain `pull_request` trigger, with `contents: read` and `pull-requests: write`.
