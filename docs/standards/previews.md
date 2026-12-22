---
type: standard
kind: capability
description: Read when adding or changing pull-request preview deployments.
version: 6.1.0
applies_to: [web, backend]
---

# Pull-request previews

A same-repository pull request labelled `preview:web` gets an isolated, disposable backend and Worker that never touch production.

## Rules

- Previews are opt-in per pull request: deploy only while the `preview:web` label is present, redeploy on pushes while it stays, and delete the Convex preview and the Worker when the label is removed.
- Closing a PR always runs cleanup, whatever its labels (`check-project` warns when `closed` is missing). Cleanup tolerates only an absent preview: Cloudflare error 10007 or 10090 (Worker not found) for the Worker, no match or HTTP 404 for the Convex preview. A run without a key skips that step ([cleanup](previews/cleanup.md)). Any other failure fails the job.
- Unrelated label changes neither deploy nor cancel a running deploy: gate each job on the label and keep concurrency at job level.
- Build previews with a wrangler env that clears routes, `"pr": { "workers_dev": true, "routes": [] }`, and set `CLOUDFLARE_ENV: pr` on the job. Without it, `wrangler deploy --name APP_NAME-pr-<N>` still carries the top-level `routes` and moves the production custom domain to the PR Worker ([build-time env selection](deployments.md)).
- Set each secret only in the `env` of the steps that use it, never on the workflow or a job, so checkout, setup actions and dependency install scripts never see it ([deployments](deployments.md)). Non-secret `vars` may stay on the job. The [template](previews/templates/preview.yml) shows which steps hold `PREVIEW_CONVEX_DEPLOY_KEY` and `PREVIEW_CLOUDFLARE_API_TOKEN`; a step the app adds sets only the secrets it uses.
- A guard step fails the job when the deploy output mentions `custom domain`. If a preview claimed the domain, redeploy production to take it back.
- Existing custom staging/production environment names and routes survive.
- The seed function is safe for a fresh disposable backend and never writes production resources.
- Previews use the Clerk development instance, and the per-PR backend trusts its issuer ([environments](environments.md)). Test-user values still never reach them: `VITE_*` values are public in the bundle.
- Only same-repository PRs deploy. Dependabot PRs get no preview, even with the label: runs that Dependabot starts get no repository secrets ([dependency updates](dependency-updates.md)). Never switch to `pull_request_target` with an untrusted PR checkout to reach secrets. Review deploy-token permissions and branch trust.
- Previews count against the Convex team's deployment quota until deleted, and apps sharing a team share it: leftovers fail every app's preview deploy. Idle expiry is not cleanup. So cleanup deletes the Convex preview first, then runs the Worker steps on `!cancelled()`, so a failed backend delete does not skip the Worker delete.
- Cleanup also sweeps previews of closed PRs and guards every Convex delete; [cleanup](previews/cleanup.md) holds those rules and the known gap. Keep them when adapting the template.

## Implementation

1. Adapt the [workflow template](previews/templates/preview.yml) as app-owned source: APP_NAME, seed function, build output, deployment environments. Keep an existing customized workflow as the start.
2. Add the `pr` env to `wrangler.jsonc`.
3. Preview values live in GitHub repository scope as `PREVIEW_<name>`, written by `env:apply preview` ([environments](environments.md)). `PREVIEW_CONVEX_DEPLOY_KEY` is a Convex preview deploy key.
4. Create the `preview:web` label.

## Verify

- An isolated PR pilot shows distinct Convex and Worker identities, seeded data, a public build URL, working auth redirects and refresh, and, on removing the label, deletion of both `pr-<N>` and the Worker.
- After a preview build, `jq .routes dist/server/wrangler.json` shows no routes.
- In the run log, the env block of checkout, the setup actions and `pnpm install` lists no secret, in `deploy` and `cleanup`.
- The [cleanup checks](previews/cleanup.md#verify) pass.
- Closing a PR that never deployed passes `cleanup`, with Wrangler's `[code: 10007]` or `[code: 10090]` in the log.
