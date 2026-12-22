---
type: standard
kind: capability
version: 1.0.0
applies_to: [mobile]
description: Checks that a Convex query caching flavor works, including account switches and the offline-readable copy.
---

# Convex query caching verify

Checks for the [Convex query caching standard](../convex-query-caching.md).

## All flavors

- Leave a screen and return within the expiration: no loading state, and no new subscription on the wire.
- Sign out and switch accounts, including directly while Convex still reports the previous identity: no previous account data appears, protected screens stay unmounted until the live backend account matches, and no old result is written under the new account's key.
- Background the app: idle subscriptions are released, and returning works normally.
- Paginated lists load and paginate as before.

## `last-known` only

- Relaunch on a persisted screen, with auth still loading and then offline: last-known data appears only once the same account authenticates and Convex connects, then updates to live. Confirmed sign-out, even right after a live result, deletes the account's entries.
- Change the bundle version, corrupt a value, make storage throw, and exceed the entry limit: no earlier entries are read, screens load from Convex, and the stored count stays bounded.

## Offline-readable copy

- Open the screen once online, then relaunch in airplane mode: the copy appears, marked offline, with every write unavailable. Other screens stay behind the gate.
- In airplane mode, with no copy, a corrupted copy, a new bundle, or after sign-out: nothing is painted, and nothing crashes. Reconnecting loads from Convex.
- Relaunch offline after signing in as another account: no copy from the previous account appears.
- bigint, bytes, and non-finite arguments and results round-trip in single and batched reads; batched errors still surface; an editor opened over cached data waits for live data.
