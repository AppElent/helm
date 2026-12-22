---
type: standard
kind: capability
description: Implementation detail for Convex account deletion, Clerk reverification, Apple revocation and the export and deletion registries.
version: 1.0.0
applies_to: [backend, web, mobile]
---

# Convex account deletion and export

Supporting detail for [account deletion and export](../convex.md#account-deletion-and-export). The [account portal](../account-portal.md) wraps this code.

## Implementation

- Deletion reports blockers such as active sessions and data others depend on. When the whole account is deleted, the Clerk user goes after the data.
- Right before the first deletion batch, after any prompt in between (such as the Apple sheet), the client reloads the Clerk session, because its factor ages are only as fresh as the last reload. It then calls `session.checkAuthorization({ reverification: { level: "second_factor", afterMinutes: 5 } })` and deletes nothing until it passes. A session that verified no second factor is judged by its first factor. This check in the app is what enforces the order: dev Clerk accepted `user.delete()` 11 minutes after sign-in (APP-528). Reference: Arcade Club, `AppElent/games` `packages/core/src/account-deletion.ts`.
- Apple revocation is a public action. It takes a fresh authorization code from the native Apple sheet plus the bundle ID of the build that showed it, and calls Apple's revoke endpoint with credentials routed through [environments](../environments.md). A failed revocation returns a stable code and does not block the deletion.
- Each registry entry reads by owner or scope, reads under a parent, or is excluded with a reason. Export omits auth subjects, invite codes and tokens.
- Introduce the registries when building export or deletion.

```ts
const EXPORT_TABLES: { [T in TableNames]: ExportTreatment<T> } = {
  users: { scope: "account", self: true, omit: ["clerkId"] },
  entries: { scope: "account", index: "by_user" },
  sessions: { exclude: "Expires within a day; holds no user content." },
};
```

## Verify

- Adding a table to the schema fails typecheck until the export and deletion registries state its treatment.
- An account switch mid-run makes deletion refuse instead of deleting the other account's data.
