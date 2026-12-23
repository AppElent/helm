---
name: verify
description: Verify that a Helm change does what it should by running the checks and driving the affected flow, not only tests or typecheck. Run before reporting a nontrivial change done.
---

# Verify (Helm)

1. Run `pnpm verify`, then `pnpm build` when the change can affect bundling or SSR. CI runs both in that order; do not pick single checks instead.
2. Drive the flow the change touches:
   - Web layout: `pnpm screenshots` renders the demo data without signing in.
   - iOS: follow [Mobile run](../../../docs/standards/mobile-run.md); a demo scenario opens the inbox without signing in.
   - A live sync, Linear write or signed-in screen: follow [Live checks](../../../docs/runbooks/live-checks.md) as the test identity, never Eric's account.
3. Without a dev server or credentials, the step 1 checks are the fallback. Say so in the PR.

The shared contract is [verification](../../../docs/standards/verification.md).
