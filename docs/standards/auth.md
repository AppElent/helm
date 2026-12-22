---
type: standard
kind: capability
description: Read when adding or changing Clerk/Convex authentication, session readiness, or account flows.
version: 4.0.0
applies_to: [web, mobile, backend]
---

# Authentication

Clerk owns sessions and navigation; Convex verifies tokens and gates every protected read and write. Steps: [setup](auth/setup.md); password-manager fields: [password managers](auth/password-managers.md).

## Rules

- Navigation, provisioning, sign-out cleanup, theming, and credential routing stay app-owned. Never put login credentials in public build variables.

### Clerk plan

- Use only Clerk features on the free plan. Today that means no MFA (authenticator app, backup codes, SMS), no Organizations, no more social connections than the free plan allows (Apple and Microsoft on; Google stays off for now), and no other Pro add-ons. Turning a paid feature on, also on a development instance for a test, needs Eric's yes first.
- Keep the apps' second-factor and `needs_client_trust` sign-in steps. They also handle Clerk's client-trust check, so this rule does not remove them.

### Session readiness and protected data

- On web and native, navigation follows loaded Clerk session state; protected data follows Convex. Clerk's isSignedIn/userId does not establish backend readiness. Never redirect solely because Convex authentication is pending ([Convex's startup-race guidance](https://docs.convex.dev/auth/debug)).
- Keep ClerkProvider and ConvexProviderWithClerk mounted above the data gate. Mount protected query providers and screens only beneath an Authenticated component or a gate checking useConvexAuth().isAuthenticated. Hooks in the gate itself or ancestors remain unprotected. While the device is offline, the gate's fallback may show an [offline-readable copy](convex-query-caching.md#offline-readable-copy-last-known-only-opt-in), which makes no Convex calls.
- Outside that boundary, pass "skip" to protected useQuery/usePaginatedQuery calls until Convex authenticates. Guard imperative queries, mutations, and actions separately and handle rejections.
- Distinguish pending authentication from failure using isLoading and app-owned recovery behavior. After bounded waiting, reveal recovery controls; never use elapsed time to authorize requests or leave an indefinite blank screen. Normal token refresh need not make isAuthenticated false.
- Authentication loss unmounts gated children. Choose the boundary deliberately; preserve drafts according to app policy and clear or partition account-specific state on logout/account switching.
- Recover from throwing query hooks with an error boundary. Retain server identity and resource-permission checks on every protected operation; gating cannot guarantee later calls succeed.

### Account flows

- Use supported Clerk UI or custom flows covering verification, MFA, password reset, incomplete sessions, and activation/finalization. A successful password request is not a completed session. Preserve failed input, prevent duplicate submissions, and translate provider codes.
- Change password: show the form only when the user has a password (`passwordEnabled`); passwordless accounts get a note instead. Show a wrong current password and a refused new one on their own fields, and pass `signOutOfOtherSessions: true` so other sessions end while this one stays.

### Password managers

- iCloud Keychain, Google Password Manager, 1Password and similar managers must offer, fill, save, and update credentials on every account screen. Mark every credential field, name the account in every form that sets a password, keep each flow in its own form or screen with a real submit, and never block paste or split a password. Field values, native AutoFill hazards and checks: [password managers](auth/password-managers.md).
- Linking the app to its website, so a manager offers the website's saved logins in the app, is the `webcredentials` part of [app links](app-links.md) (associated domains and the `apple-app-site-association` file).

## Verify

Verify zero protected requests while Clerk is signed in and Convex is delayed, including provider-level subscriptions. Test authentication gained/lost/regained, account switching, draft handling, stalled-handshake recovery without redirect loops, new/existing accounts, incomplete/MFA flows, expired sessions, and unauthorized calls. Exercise cold launch and background/resume on a native device/build; report runtime verification separately from helper tests.
