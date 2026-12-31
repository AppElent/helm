---
type: standard
kind: capability
description: Read when adding, changing, or reviewing Convex query reads, subscription retention, or local read caches in an Expo app.
version: 2.1.0
applies_to: [mobile]
---

# Convex query caching

Screens return to recently viewed data without reloading, through one query module and a fixed set of flavors, with no cache code in screens. Steps: [setup](convex-query-caching/setup.md); checks: [verify](convex-query-caching/verify.md).

## Rules

### All flavors

- **Default:** `retention` (Layer 1), for online-first apps. `last-known` (Layers 1 and 2) only when the project decided to keep disposable copies of account data on the device so cold starts paint before queries answer. A project adopts exactly one flavor, recorded in `CODING_STANDARDS.md` as `Convex query caching: <flavor>`; with none recorded, ask before adding one. Never mix flavors or add per-screen or per-feature caches. Lifetimes and size limits are app values.
- One app-owned query module provides `useQuery`, `useQueries`, and `usePaginatedQuery`; screens never import them from `convex/react` (Biome's `noRestrictedImports` enforces it). Mutations, actions, imperative `client.query`, and connection/auth hooks may.
- Never manually refresh or refetch subscribed data.
- The cache stays below the gate required by [auth](auth.md) and never shows data before Convex authenticates, except an [offline-readable copy](#offline-readable-copy-last-known-only-opt-in) in the gate's offline fallback.
- A direct account switch disables the protected query subtree until the live backend identity matches the selected account, because Convex's auth boolean may lag.

### Layer 1: subscription retention (`retention`, `last-known`)

- `useQuery` and `useQueries` read through `convex-helpers/react/cache`, which keeps a subscription alive after its last consumer unmounts, so a remount with the same function and arguments returns data at once.
- Retention has one finite expiration and maximum idle count, set in the query module and recorded with the flavor; no per-query lifetimes.
- The provider is keyed by account, so sign-out or account change disposes every subscription. Backgrounding releases idle subscriptions and disables retention until the foreground; mounted subscriptions continue.
- Hooks pass arguments unchanged and never skip queries on hidden screens. `usePaginatedQuery` passes through unretained.

### Layer 2: last-known value on disk (`last-known` only)

- A disposable copy of query results is read synchronously on mount and shown until the live result replaces and rewrites it. **Default:** `expo-sqlite/kv-store`.
- Arguments and values use Convex's `convexToJson`/`jsonToConvex` inside JSON, keeping bigint, bytes, and non-finite numbers. Correctness comes from the key (cache version, account, function, arguments). The version changes with every JS bundle (native build plus OTA update id), so new code never reads an old shape.
- Startup and sign-out delete entries outside the current version and account; writes are synchronous, so none survives account cleanup. Skip oversized values and enforce the total entry bound on each insertion; record both limits.
- Every storage failure (missing storage, read, parse, write, quota) is a cache miss: the cache never breaks a screen, blocks a write, or holds the only copy of data.
- Persistence is opt-in per backend module through one allowlist in the query module, covering `useQuery` and each `useQueries` request. Batched errors stay errors, never disk fallbacks.
- A cached value is for display only. Seeding a form, deciding a write, or reading state that must be current (an active session, a lock, a balance) uses `useLiveQuery`/`useLiveQueries`, which skip Layer 2.
- Disk fallback requires Convex-confirmed authentication and a connected socket; offline cold starts paint only an offline-readable copy.
- Never persist search results, paginated or growing history, or functions the allowlist excludes.

### Offline-readable copy (`last-known` only, opt-in)

- A read-only fallback, not offline support, for the few things needed without network. A second allowlist names its modules, it reuses the Layer 2 store, and only the gate's offline fallback shows it, with every write disabled. All rules: [offline-readable copy](convex-query-caching/offline-readable.md). Writes without signal need a per-feature outbox: [offline writes](convex-query-caching/offline-writes.md).
