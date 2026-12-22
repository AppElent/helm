---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, mobile]
description: Sentry user feedback context, screenshot attachments, screenshot detection, and a deterministic replay acceptance test.
---

# Sentry feedback and replay

Steps for the [Sentry monitoring standard](../sentry-monitoring.md).

## Feedback

- Feedback can carry device, build and user context, breadcrumbs, a linked error, and a replay when one exists. A sampled-out or unavailable replay cannot guarantee that context, so attach a sanitized route or screen name explicitly when support needs to know where the form opened.
- User-entered feedback is separate from automatic telemetry redaction; verify which fields survive the event hooks.

## Screenshots

- Feedback screenshot attachments are separate from automatic error screenshots and replay. Enable the widget's screenshot controls deliberately, let users preview and remove the image, and verify delivery.
- Replay masking does not redact a standalone screenshot. Avoid collecting an unreviewed screenshot of sensitive app content.
- Native apps can detect a foreground screenshot with [Expo ScreenCapture](https://docs.expo.dev/versions/latest/sdk/screen-capture/). The notification is not the image: record a structural breadcrumb with the screen name or offer a feedback action, and upload an image only through the attachment flow. iOS and Android 14+ need no photo-library permission; older Android has extra permission constraints. Browsers have no reliable OS-screenshot notification. Verify against the app's Expo SDK, and rebuild when adding the native dependency.

## Replay acceptance test

1. Use a dedicated deployed preview or native release-test build.
2. Temporarily sample all test sessions, or start replay through the SDK API.
3. Walk a short flow and send a controlled test error.
4. Inspect the linked replay and its masking in Sentry, then restore normal sampling.

Local delivery guards and native development-mode disabling stay intact. Never assume a feedback submission forces an unsampled replay to upload.
