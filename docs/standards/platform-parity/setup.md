---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, mobile]
description: Steps to adopt the typed feature list and its route check for platform parity.
---

# Platform parity setup

Steps for the [platform parity standard](../platform-parity.md).

1. Copy [`features.ts`](examples/features.ts) to `packages/core/src/features.ts` and fill `FEATURES`.
2. Copy [`feature-manifest-check.ts`](examples/feature-manifest-check.ts) to `scripts/` unchanged (fix it upstream in developer-home first) and add a test next to it that the root Vitest run picks up:

   ```ts
   import path from "node:path";
   import { fileURLToPath } from "node:url";
   import { FEATURES } from "@app/core/features";
   import { expect, it } from "vitest";
   import { checkFeatureManifest, findBroadPatterns, listRouteFiles } from "./feature-manifest-check";

   const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

   it("maps every route to a feature", () => {
     const routes = {
       web: listRouteFiles(path.join(repo, "src/routes"), "web"),
       mobile: listRouteFiles(path.join(repo, "apps/mobile/app"), "mobile"),
     };
     expect(checkFeatureManifest(FEATURES, routes)).toEqual([]);
     for (const warning of findBroadPatterns(FEATURES)) console.warn(warning);
   });
   ```

   The checker reads route files as TanStack Router and Expo Router load them. It does not read TanStack's `routeFilePrefix` or `routeFileIgnorePattern`; an app that sets them passes a matching `ignore` list. A native variant (`home.ios.tsx`) counts for the whole mobile platform.
3. Make share targets open the app per [app links](../app-links.md).
