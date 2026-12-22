---
type: standard
kind: capability
description: Read when making a shared, join, or invite link open the installed app, or when setting up the associated domains that let password managers fill and save app logins.
version: 3.0.0
applies_to: [web, mobile]
---

# App links

A link on the web origin opens the installed app on the matching screen, survives sign-in, and still works in a browser without the app. The same domain association lets password managers offer the website's saved logins in the app. Steps: [setup](app-links/setup.md).

## Rules

- Shared links are `https` links on the production web host ([platform parity](platform-parity.md)). Each claimed path has a web route that works without the app.
- One module lists the claimed links with [`createAppLinks`](app-links/examples/app-links.ts): host, every variant's scheme, and per link the path, its validators, and the app route. A link is a path with one variable segment (`/join/<token>`) or an exact path with query keys (`/join?token=…`); unknown or invalid keys are dropped. `app.config.ts`, `+native-intent.tsx`, the auth guards, and the test all read it. No second list of paths.
- Claim narrowly: exact paths, never `/*`. The app keeps working when the web adds pages.
- One `public/.well-known/apple-app-site-association` per web origin, built by `buildAasa`, with both `applinks` and `webcredentials`. It lists the Production and Preview bundle IDs as `<TeamID>.<bundle ID>`, Preview first. Serve it as `application/json` through `public/_headers`; it has no extension and iOS rejects other types.
- Production and Preview builds claim the production host; both use the production backend ([mobile distribution](mobile-distribution.md)). Development and Test builds claim nothing, so a local build never takes over real links.
- `ios.associatedDomains` comes from `iosAssociatedDomains(host, claims)`: `applinks:<host>` and `webcredentials:<host>` when the variant claims links, and no key at all otherwise (an empty list still adds the entitlement). Set `ios.appleTeamId` beside it.
- `+native-intent.tsx` routes through `systemPath`: a claimed link opens its route, any other web link or malformed claimed link opens home, other scheme links (sign-in callbacks) pass through. An app with its own rewrites (a share extension) runs them first and then `systemPath`.
- A link opened while signed out opens its screen after sign-in, through [`pending-link.ts`](app-links/examples/pending-link.ts). It is held in memory only.
- The target screen validates its parameter again and handles an expired or unknown one with a message and a way home; it never assumes the link was valid.
- Link and domain changes are native config: they need a new build, and an OTA update cannot ship them. Merge them with the build planned, per [releases](releases.md).
- Before the first build that claims links, the owner reruns EAS credentials interactively, or signing fails ([setup](app-links/setup.md#implementation), step 7).
- **Default:** iOS only. Android app links (`assetlinks.json`, `intentFilters` with `autoVerify`) wait until a project ships Android builds; park them in a sub-issue.

## Verify

- The link test passes in CI.
- `curl -sI https://<host>/.well-known/apple-app-site-association` returns `200` and `content-type: application/json`, on production and staging.
- On a device with the Preview build: a claimed link tapped in Notes or Messages opens the app on its screen (pasting into Safari's address bar never opens an app). Signed out, the same link opens that screen after sign-in. A long press shows "Open in <App>".
- Without the app, the link opens the web page and the action can be completed there.
- With the login fields set up per [auth](auth.md), the sign-in screen's keyboard bar offers the website's saved login.
- iOS caches the AASA through Apple's CDN for up to a day. When a new file does not take effect, check `https://app-site-association.cdn-apple.com/a/v1/<host>` before debugging the app.
