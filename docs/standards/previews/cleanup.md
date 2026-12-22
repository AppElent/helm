---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, backend]
description: Rules the preview cleanup job keeps when sweeping and deleting Convex previews, and how to check them.
---

# Preview cleanup

Rules for the [previews standard](../previews.md). The [template](templates/preview.yml) implements them; an adapted workflow keeps them.

## Rules

- Every cleanup run also sweeps: it deletes each preview `pr-<M>` whose PR is no longer open, so a preview an earlier cleanup missed goes at the next close. It reads open PRs after listing deployments, so a new PR's preview is never swept; before deleting another PR's preview it rechecks that PR is still closed, so a just-reopened PR keeps it; and its final check looks only at this run's deletions, so a PR closing meanwhile cannot fail it. It never touches previews with other identifiers or any non-preview deployment.
- Known gap: removing the label mid-deploy cancels the deploy, but Convex may finish creating `pr-<N>` after cleanup listed; that preview idle-expires or is deleted from the dashboard.
- The Convex delete goes through the management API with `PREVIEW_CONVEX_DEPLOY_KEY`. It refuses a key without the `preview:` prefix, deletes only a deployment whose `deploymentType` is `preview` and whose `previewIdentifier` is `pr-<N>`, retries with connect and total timeouts, then lists again and fails if `pr-<N>` remains.
- The Convex step fails when the list is not exactly one JSON array, when a listed row has no string `deploymentType` or a preview has no string `previewIdentifier`, or when a matched name is not a plain deployment slug, so an API change cannot silently leak previews or send a stray delete.
- A run without the key skips the Convex step: a notice for Dependabot, a warning for anyone else. The Worker delete skips the same way without a Cloudflare token.
- The cleanup job needs `pull-requests: read`, plus `curl` and `jq` on the runner.

## Verify

- Run the Convex step with a PR number that has no preview: it reports no preview to delete and succeeds.
- "No Convex preview to delete" while the project lists other previews is normal: other open PRs' previews count. It does not mean the management API's fields changed; the step fails on its own when previews lack `previewIdentifier`.
