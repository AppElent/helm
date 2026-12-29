---
type: standard
kind: capability
description: Read when adding or changing in-app test data, its Settings section, or the TEST_DATA_EMAILS gate.
version: 1.0.0
applies_to: [web, mobile, backend]
---

# Test data

Allowed accounts load and clear marked test data from Settings, production included, never touching real data.

## Rules

### Gate

- Convex decides. Gate every test-data function with `testDataAllowed(ctx)` from [the gate example](test-data/examples/test-data-gate.ts), added to `convex/lib/auth.ts` ([Convex](convex.md)). It matches the Clerk `email` against `TEST_DATA_EMAILS` (comma-separated, trimmed, case-insensitive) and requires `emailVerified: true`; anything else is off.
- `TEST_DATA_EMAILS` lands only in `convex-functions` (`testDataEmails` in the [environments example](environments/examples/env.manifest.ts)), never in client code or a `VITE_`/`EXPO_PUBLIC_` name.
- **Default:** production lists the owner's account; local, dev and preview the shared test account. Staging never gets the list.
- Revoke with the value `,` (`env:apply` skips empty values, keeping the old list), then delete open previews: they copied it when created.
- Gate on the list alone, never the deployment, Clerk instance or an `ENABLE_*` flag.

### Functions

- `testData.availability` (query) returns `{ available: boolean }` (plus app fields); signed out is `false`. Settings shows the section only when true.
- `testData.load` and `testData.clear` (mutations) call the gate again and throw the app's `unavailable` error when it is false.
- `load` clears earlier test data first; twice leaves one set.
- Batch work that outgrows one transaction ([Convex](convex.md)); the gate runs in the public mutation, before scheduling.

### Marking

- Mark every test record: `isTestData: true` on the record, or a test container (group, household, round) that `load` creates and whose children go with it. Record the choice per table in the app's contract.
- A test container's name says so; what a user adds inside it is test data too.
- `clear` selects by the caller **and** the marker through an index (owner plus `isTestData`, or the caller's test containers), never one alone. Real records of an allowed account and another account's test data survive `load` and `clear`.
- `clear` also removes or recomputes what test records fed (aggregates, counters, search documents, jobs).

### Settings section

- One "Test data" section in Settings, on web and every mobile app.
- Load and Clear (destructive style) buttons, each behind a confirmation; disabled with progress while running, then a success toast or the error.
- Copy in NL and EN comes from [the messages example](test-data/examples/messages.ts), moved into the app's catalogs ([i18n](i18n.md)).

## Implementation

1. Copy the `testDataEmails` entry into `env.manifest.ts`; the owner sets `test-data-emails` in Infisical (dev, staging and prod tiers); the agent runs `env:apply` per environment ([environments](environments.md)).
2. Add the gate to `convex/lib/auth.ts`, then add `convex/testData.ts` with the three functions.
3. Add the Settings section, reading `testData.availability`.
4. Confirm the Clerk token carries `email` on each instance Convex trusts:
   - A `convex` JWT template: claims `"email": "{{user.primary_email_address}}"` and `"email_verified": "{{user.email_verified}}"`, readable through the Backend API (`GET /v1/jwt_templates`).
   - The native Convex integration (no template): the same claims in Dashboard › Sessions › Customize session token, set by the owner.
   - Proof: signed in with a listed account where the list is set, `testData.availability` returns `true`; `false` means a missing claim, `email_verified` not `true`, or an account off the list.

## Verify

- The gate's tests pass: listed email, other email, case difference, extra whitespace, empty or unset list, no email or verification claim.
- Convex tests: `availability` is false for an unlisted account and signed out; `load` and `clear` throw for an unlisted account; `load` twice leaves one set; `clear` leaves an unmarked record of the same user and a second listed account's test data.
- After revoking with `,`, `availability` returns `false`.
- On dev (test account) and production (owner), the section shows, Load fills the app and Clear removes only test data; another account sees no section.
