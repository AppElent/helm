---
type: standard
kind: capability
version: 2.0.0
applies_to: [web, mobile, backend]
description: Per-surface Sentry setup for local previews, credentials and source maps, with links to Convex reporting and feedback.
---

# Sentry setup

Steps for the [Sentry monitoring standard](../sentry-monitoring.md).

## Environments and local previews

Name environments from deployment identity, not build optimization: a production bundle can run on localhost, and Wrangler can supply production bindings in local preview, so `environment_name=production` does not prove a request is deployed.

- **Default:** disable local delivery. Check the browser URL before initialization and the server request URL before entering the Sentry wrapper. Parse the URL and compare its hostname; never search the whole URL for "localhost". Cover `localhost`, `.localhost`, IPv4 and IPv6 loopback, and the wildcard address preview tooling uses:

  ```ts
  export function isLocalReportingUrl(url: string): boolean {
    const host = new URL(url).hostname.toLowerCase();
    return host === "localhost" || host.endsWith(".localhost") ||
      host === "[::1]" || host === "0.0.0.0" ||
      /^127\.\d+\.\d+\.\d+$/.test(host);
  }
  ```

- Workers dispatch local requests straight to the app handler and deployed requests through the instrumented handler with its environment and execution context; keep request state isolated. Browser delivery also requires development mode off.
- An app that deliberately captures locally uses an explicit development environment and tests that path. LAN addresses, tunnels, and custom local domains need their own handling; the helper cannot spot every development host.
- Regression test: a localhost SSR 500 with production bindings keeps the app response and never enters the wrapper; a deployed request still does. Old events keep their original environment labels after the fix.

## Credentials and source maps

| Value | Purpose | Destination |
| --- | --- | --- |
| DSN | Sends events to the selected project | Public browser/native config or server runtime |
| `SENTRY_AUTH_TOKEN` | Authorizes build artifact uploads | Private local tooling, deploying CI jobs (not check-only builds), EAS build/upload |
| Organization/project | Selects the upload target | Build configuration aligned with the DSN |
| Release/dist or debug IDs | Ties artifacts to events | Matching build and runtime metadata |

- A DSN does not authorize uploads; reuse an existing token with upload permissions.
- Route values per [environments](../environments.md). An existing key such as `sentry-auth-token` suffices when its routing, sync, permissions, and upload target are right. Plans and name-only checks prove neither token validity nor a successful upload.
- Writing `SENTRY_AUTH_TOKEN` to `.env.local` does not populate `process.env` in a Vite config or a standalone Node script: load the file through a supported mechanism or pass the variable to the process, keeping shell and CI overrides. No broad dotenv loading that could copy unrelated secrets into public config. Verify how each command loads credentials. Never print tokens while checking presence.
- Web: generate hidden source maps, upload the real client and server outputs with the supported plugin, then remove public client maps before deployment and service-worker precaching. Check the final artifact, including maps a later build step generates.
- Native releases need native debug symbols. OTA updates need maps for the exact exported update: confirm credentials before publishing, keep channel and environment selection, and fail visibly on upload errors. If publishing succeeds and the upload fails, retry the upload for that artifact instead of publishing another update ([Expo/Sentry guide](https://docs.expo.dev/guides/using-sentry/)).

## Convex reporting

Managed reporting, the job-failure reporter, and the log forwarder: [Convex reporting](convex.md).

## Feedback, screenshots, and replay testing

Feedback context, screenshot attachments, and the replay acceptance test: [feedback and replay](feedback.md).
