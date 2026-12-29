---
type: standard
kind: pattern
version: 1.0.0
applies_to: [mobile]
description: Read when a feature must keep working without signal, before adding a write queue or outbox to an Expo app on Convex.
---

# Offline writes: query caching or a durable outbox

When the [Convex query caching standard](../convex-query-caching.md) is enough without signal, and when a feature needs a durable outbox instead.

## Rules

- **Default:** no write queue. A feature whose users only need to *see* last-known data without signal uses the app's flavor, or the [offline-readable copy](offline-readable.md) for a cold start; its writes wait for the connection, and the screen says so.
- A durable outbox is a deliberate exception for one feature, never for the app. Add it only when the feature fails its main use without one, because users must:
  - make writes with no signal, in a running app or opened without signal;
  - keep those writes through an app kill, cold start or update until the server has them;
  - replay them safely after a lost answer, a double send, or a newer change from another device;
  - keep them, or knowingly discard them, through an auth lapse or sign-out while they wait.
- Convex's own client queue alone never counts as offline writes: it lives in memory and dies with the app.
- Record the exception in an app ADR (the feature, the writes it covers, what still needs the connection) and in the `Convex query caching` binding in `CODING_STANDARDS.md`. Everything else in the app keeps the default.

## What an outbox must handle

- **Persisted first.** A write is kept on disk before the UI shows it as done; a write the device could not keep is refused on the spot, never shown as queued. Outbox entries are not cache entries: they are keyed by account, survive bundle changes, are never evicted, and carry a shape version so an older shape is not misread.
- **Idempotent server mutations.** Each entry has a client id the server applies once, with a stored receipt. The receipt is bound to a digest of the change, so a reused id with another change is refused, not answered as applied. The mutation runs the same ownership and access checks as its online twin.
- **Order.** Replay oldest first, one at a time. Once an entry may have been sent, nothing cancels it, and a new write for the same scope queues behind it rather than going live.
- **Conflicts and lost answers.** Name the rule per write: compare-and-set on a revision, or an absolute write that is safe to repeat (a check, not a toggle). A write the server refuses or loses to a newer value is reported to the user, never dropped silently.
- **Auth.** Each entry names the account it was made under; the server refuses it for any other. A run stops when the session goes and resumes after sign-in. Sign-out with pending writes warns with what would be lost and discards only those entries once sign-out succeeds.
- **Visible state.** Pending writes show as waiting where they appear, with a short app-wide signal until they drain.
- **Tests.** Survives a kill (re-read from storage), double replay is a no-op, conflict and refusal paths, another account on the same device, sign-out with pending writes.

## Worked examples

- **Fairway round outbox** ([golf-app#358](https://github.com/AppElent/golf-app/pull/358), [binding](https://github.com/AppElent/golf-app/blob/main/CODING_STANDARDS.md#mobile-appsmobile)): one JSON list per account in `expo-sqlite/kv-store`, scores replayed with an `operationId` receipt and a `revision` compare-and-set, auth kept through dead zones, a sign-out warning. Scoring from a cold start stays read-only.
- **Gather grocery outbox** ([ADR-0057](https://github.com/AppElent/gather/blob/main/docs/adr/0057-groceries-work-offline-on-the-phone.md)): durable entries in the last-known store beside the offline-readable copy, four changes replayed through one mutation with digest-bound receipts, account-bound entries, refusals shown on the list, and writes from the cold-start fallback.
