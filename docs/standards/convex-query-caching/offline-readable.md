---
type: standard
kind: capability
version: 1.1.0
applies_to: [mobile]
description: Rules for the opt-in offline-readable copy of the `last-known` Convex query caching flavor.
---

# Offline-readable copy

Rules for the offline-readable copy in the [Convex query caching standard](../convex-query-caching.md#offline-readable-copy-last-known-only-opt-in). Checks: [verify](verify.md#offline-readable-copy).

For the few things a person needs without network, such as a card shown at a till. It is a read-only fallback, not offline support: when the copy is missing, unreadable, outdated, or from another bundle, the screen waits for Convex as if there were none.

- A second allowlist in the query module names the offline-readable backend modules, each also persisted; record them with the flavor.
- It uses the Layer 2 store, key, and codec. Never add tables, schemas, migrations, a second store, a write queue, sync, or offline edits; writes without signal are a separate exception under [offline writes](offline-writes.md).
- Persist only what the screen draws. Files and photos stay online; derive on the device what it can (barcode images, bundled assets).
- Offline paint requires no connection, a session the auth provider restored locally, and an account matching the last one Convex confirmed on this device. That marker sits in the same store; confirmed sign-out deletes it with the entries.
- The gate's offline fallback shows display-only views that read the copy alone, make no Convex calls, hide or disable every write, and say the data is offline. Every protected screen and query stays behind the gate, which swaps in the normal screens once Convex authenticates.
- When Convex connects, live data replaces the copy. If it confirms a different account, the offline screens unmount and the entries are pruned before anything else renders.
