---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, mobile]
description: Steps to wire Clerk and Convex authentication, the web account UI starters, and native helpers.
---

# Authentication setup

Steps for the [authentication standard](../auth.md).

### Web wiring

Follow [Convex's Clerk integration](https://docs.convex.dev/auth/clerk). Validate public configuration through the app's environment schema; keep server keys server-only. For @clerk/react (Clerk Core 3) apps:

```tsx
import { ClerkProvider, useAuth } from '@clerk/react';
import { ConvexReactClient } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';

const convex = new ConvexReactClient(publicConvexUrl);
// publicClerkKey/publicConvexUrl come from app-validated public configuration.
<ClerkProvider publishableKey={publicClerkKey}>
  <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
    <App />
  </ConvexProviderWithClerk>
</ClerkProvider>;
```

Use the installed SDK's adapter; preserve its generation and app-specific router options.

### Web account UI

For @clerk/react (Clerk Core 3) custom flows, copy the [web examples](examples/web/index.ts) and their siblings into an app-owned directory; the index header lists what they provide and need. Import [tokens.css](examples/web/tokens.css) from the app stylesheet, map its `--auth-*` variables onto the app palette (keep `--auth-border` at 3:1 or more against the page, card and field backgrounds, `--auth-fg` and `--auth-muted` at 4.5:1, and `--auth-accent-fg` at 4.5:1 on `--auth-accent`, also at the primary button's 90% hover opacity), and add the [env typings](examples/web/vite-env.d.ts) unless the app already declares those keys. Routes, labels, and branding stay app-owned through `AuthConfigProvider` and component props.

### Native and headless behavior

Copy needed [native helper](examples/native.ts) behavior into app-owned code. Use the installed @clerk/expo version's official token cache and session finalization.
