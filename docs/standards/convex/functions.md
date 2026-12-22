---
type: standard
kind: capability
description: Starter code and checks for Convex auth, keyed errors and convex-test, supporting the Convex backend standard.
version: 1.0.0
applies_to: [backend]
---

# Convex function starters

Supporting detail for the [Convex backend standard](../convex.md).

## Implementation

```ts
// convex/lib/errors.ts
import type { ServerErrorCode, ServerErrorParams } from "@app/core/errors";
import { ConvexError } from "convex/values";

export function appError(code: ServerErrorCode, params?: ServerErrorParams) {
  return new ConvexError(params ? { code, params } : { code });
}

// convex/lib/auth.ts
export async function requireUserId(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw appError("signInRequired");
  return identity.subject;
}
```

```ts
// vitest.config.ts: one project among the app's others (needs @edge-runtime/vm)
{ extends: true, test: { name: "convex", include: ["convex/**/*.test.ts"], environment: "edge-runtime" } }
```

- Test each public function with and without `t.withIdentity(...)`.
- `errorMessage` treats a value without a known code (network failure, crash, invariant) as the fallback.
- An existing app adopts the rules per function as it touches it, but first fixes public functions without an auth call as security bugs.

## Verify

- `git grep -n "ctx.auth.getUserIdentity" convex` matches only `convex/lib/auth.ts`.
- `git grep -L "requireUserId\|getOptionalUserId" convex/*.ts` lists no module with a public function.
- Every public function has `args` and `returns`; every `ConvexError` passes an object with a `code`.
- The convex Vitest project runs in CI and includes an unauthenticated test per public function.
