---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, mobile, backend]
description: One-time steps to enable Dependabot security updates, version updates and the blast-radius labeler in a repository.
---

# Dependency updates setup

Steps for the [dependency updates standard](../dependency-updates.md).

1. Enable alerts and security updates:
   `gh api -X PUT repos/<owner>/<repo>/vulnerability-alerts` and
   `gh api -X PUT repos/<owner>/<repo>/automated-security-fixes`.
   Enable **Grouped security updates** in Settings → Advanced Security; it has no REST endpoint.
2. Copy the [Dependabot template](templates/dependabot.yml) to `.github/dependabot.yml` (project-owned). Keep the npm entry at the workspace root (`directory: "/"`) and remove any member-directory entries, set the cooldown from `pnpm-workspace.yaml`, drop the Expo ignores for web-only apps, and add patched packages. Keep the peer groups for packages the project uses (with `@cloudflare/vite-plugin` beside `wrangler`, and `@cloudflare/*` kept for other packages) and add one for any other peer-linked set; check that no peer is covered only by a wildcard.
3. Guard secret-dependent PR workflows. To label blast radius, copy the [labeler template](templates/dependabot-blast-radius.yml) unchanged to `.github/workflows/dependabot-blast-radius.yml`, delete any older labeler, and create the labels that are missing. This creates only absent labels and never changes an existing label's color or description:

   ```bash
   existing=$(gh label list --limit 500 --json name --jq '.[].name')
   create() { grep -qx "$1" <<<"$existing" || gh label create "$1" --color "$2" --description "$3"; }
   create blast-radius:low 0e8a16 "Copy, styling, small fixes, tests, docs. Green CI and self-check"
   create blast-radius:med fbca04 "Features, UI flows, shared behaviour, new dependencies. One code review"
   create blast-radius:high b60205 "Schema, migrations, auth, payments, secrets, CI/deploy, major upgrades. One review, rollback noted"
   ```

4. Note the Dependabot setup in the project's dependency-upgrade runbook.
