---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, mobile]
description: Steps to add claimed app links, the AASA file, associated domains, and the Associated Domains capability to an Expo app.
---

# App links setup

Steps for the [app links standard](../app-links.md).

## Implementation

1. Copy [`app-links.ts`](examples/app-links.ts) and [`pending-link.ts`](examples/pending-link.ts) to `apps/mobile/src/lib/`. Define the app's links there and export the result as `appLinks`.
2. In `app.config.ts`:

   ```ts
   const claims = variant === "production" || variant === "preview";
   ios: {
     ...config.ios,
     bundleIdentifier: id,
     appleTeamId: APPLE_TEAM_ID,
     ...iosAssociatedDomains(APP_LINK_HOST, claims),
   },
   ```

3. `app/+native-intent.tsx`:

   ```ts
   export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
     return appLinks.systemPath(path);
   }
   ```

4. Wire the guards as the header of `pending-link.ts` describes.
5. Write the AASA file from `buildAasa(APP_IDS, LINKS)` and add to `public/_headers`:

   ```
   /.well-known/apple-app-site-association
     Content-Type: application/json
   ```

6. Copy [`app-links.example-test.ts`](examples/app-links.example-test.ts) to `scripts/app-links.test.ts`, import the app's values, and add the app's own valid and malformed links.
7. Before the first build that claims links, the owner runs `eas credentials -p ios` interactively (signed in to Apple) for each claiming profile, so EAS adds the Associated Domains capability to the App ID and regenerates the profile. A non-interactive build reuses the old profile and fails at signing with "doesn't include the Associated Domains capability". An agent hands the owner the exact command instead of exporting an App Store Connect key.
8. Build Preview (`preview-internal`) and install it.
