---
type: standard
kind: capability
version: 1.0.0
applies_to: [mobile]
description: Steps to adopt a Convex query caching flavor in an Expo app.
---

# Convex query caching setup

Steps for the [Convex query caching standard](../convex-query-caching.md).

## Implementation

1. Install `convex-helpers` at a version whose `convex` peer matches the app. Recheck the retention starter's registry adapter when upgrading it. For `last-known`, also run `pnpm exec expo install expo-sqlite` and rebuild a development client if SQLite is newly added.
2. Copy the flavor's starter into the app's client query folder: [retention](examples/retention.tsx), or that file plus [last-known](examples/last-known.ts). Mount its `QueryCacheProvider` (`retention`: around the authenticated subtree; `last-known`: above the auth gate, kept mounted while signed out) and pass `account`, `confirmedAccount`, and `fallback`, plus `bundleVersion` for `last-known`, as the starter's header comment specifies. `confirmedAccount` is the live backend viewer query's result, derived from `ctx.auth`; never a disk copy or local identity.
3. Merge the [baseline](../baseline.md) Biome fragment, which scopes `noRestrictedImports` to consumer directories. Exclude every app-owned query boundary file (the copied starters and the identity-query adapter); their direct Convex imports implement the boundary.
4. Change screen imports to the module. With `last-known`, move editors and current-state reads to `useLiveQuery`/`useLiveQueries`.
5. Delete per-feature retention or mirrors that the flavor replaces.
6. `last-known` only: to persist another area later, add its backend module to the allowlist, exclude any of its functions that must stay live-only, verify its screens, and delete its local retention.
