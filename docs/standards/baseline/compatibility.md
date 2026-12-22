---
type: standard
kind: platform
description: Read when reading or acting on a compatibility (breaking.yml) report on a pull request.
version: 1.0.0
applies_to: [all]
---

# Compatibility checks

What each check of the [baseline](../baseline.md#compatibility-evidence) compatibility workflow reports.

| Check | Fails when |
| --- | --- |
| `schema_additive` | A Convex table, field, or index is removed, a required field added, or a type narrowed. Indexes and optional fields are additive. A wider union or a required field turning optional is unknown. |
| `no_api_removal` | A public Convex module export or registered MCP tool loses its name or an argument key, or gains a required argument. Review argument types, returns, and behavior separately. |
| `no_required_env_added` | A new entry is required, or an existing one becomes required or acquires destinations. |
| `no_native_change` | The mobile fingerprint changes for a variant or platform. |
| `migration_present` | The schema fails without a `convex/migrations.ts` change (component migrations count). An unknown schema, such as a wider union, without one is unknown: decide in review whether existing data needs a migration. Verify in review that a migration covers the change. |

- Missing components pass with evidence. Read failures and unsupported layouts give unknown.
- The comment names the head and base commits it compared. If either moved during the run it reports unknown; re-run the latest run that was not skipped. A later change on the base branch does not update the comment, so check the base it names.

## Code review

Each code review reports `breaking` as `none` or names the affected client and what breaks, with `quotes` of exact changed lines including the leading `+` or `-`; missing or unmatched quotes give unknown. With two reviewers both clear the same head. Without review, compatibility cannot pass.
