---
type: standard
kind: platform
description: Read before running, driving, or screenshotting an app's mobile build on an iOS simulator.
version: 4.1.0
applies_to: [mobile]
---

# Running the mobile app on a simulator

[Script details](mobile-run/details.md) · [Store screenshots](mobile-run/store-screenshots.md).

## Rules

- **One script, one config.** `node scripts/run-mobile.mjs`, synced and never edited in an app, runs every app's dev client; no app keeps its own driver. Each app declares only `"runMobile": { "bundleId": "<development bundle ID>", "port": <base> }` in `apps/mobile/package.json`. Base ports: Foundry 8090, Fairway 8091, Gather 8092, Arcade Club 8093. `up` moves to a free port and never reuses or stops another checkout's Metro ([ports](mobile-run/details.md#ports)).
- **Devices come from Simlock, through T3.** Lease with T3's `device_list` and `device_open` on the **Simlock** host (`simlock:ios:<model>`; `iPhone 17 Pro` unless the task needs another) and pass the returned `agent-device` command to `up --device <command>` (or `RUN_MOBILE_DEVICE`). Never lease from **This machine**: those stock simulators are Eric's.
- **Drive only through that command** (`ad`, `signin`, `ss`), so Eric can watch in T3's Device panel. `xcrun simctl`, Maestro and a plain `agent-device` cannot see Simlock's device set. Never use the desktop iOS Simulator tool or computer use ([agent permissions](agent-permissions.md#driving-simulators-unattended)).
- **Return the device:** `down`, then `device_close` with `shutdown: true`, before the thread ends, even after a failed `up`.
- **Private state.** Commands stop when the state directory is not private; point `RUN_MOBILE_STATE` only at a directory only you can write ([state](mobile-run/details.md#state)).
- **Backend check.** `up` stops when the bundle Metro serves inlines a different `EXPO_PUBLIC_CONVEX_URL` than `apps/mobile/.env.local` (and `.env`). Make no writes until `backend` passes. The check prints only Convex origins; never grep or print a bundle: it inlines the test user's password.

## Simulators on the Mac

Simlock (`npm i -g simlock`, started at login) creates a simulator per lease, deletes it on return, and queues when full.

- **Boot cap** `maxRunning: 4`. Over it, wait in the queue; never boot one another way. Change the cap only with `simlock config set capacity …` and a daemon restart.
- **No cleanup by hand.** Never run `simlock release --all`, `simlock nuke` or `simctl` against `~/.simlock/devices` (guarded). `simlock status` lists leases; `simlock doctor` checks the install (agent-device 0.21.40 or later).

## Commands

```bash
R="node scripts/run-mobile.mjs"        # from the leasing thread's repo root: T3 accepts `install` only there
$R up --device <command>               # install dev client, start Metro, open in English
$R up --device <command> --lang nl --clear --env K=V  # Dutch, no Metro cache, extra env (down first)
$R signin [--email E --password P]     # throwaway users for destructive flows
$R ad snapshot -i                      # accessibility tree with @refs
$R ad press 'label="Settings"' --settle
$R ad wait text "Saved" 20000          # assert; exit 1 on timeout
$R ss ~/Developer/.screenshots/APP-123/ios-home-390-light.png
$R reload | logs 40 | backend | state
$R down                                # then device_close (shutdown: true)
```

## Dev client

`up` installs the newest `.app` matching `bundleId` from Xcode DerivedData or `~/Developer/.builds/<repo>/` (or `RUN_MOBILE_APP`). With none it stops: run `pnpm --filter ./apps/mobile devbuild:ios --build-only` ([mobile baseline](mobile-baseline.md#local-ios-builds)), then `up` again. Never build with plain `expo run:ios`: with a watch target it picks the watch or a widget. After native or config-plugin changes, rebuild, `down`, close the device and lease a fresh one.

## Store screenshots

`scripts/store-screenshots.mjs` takes App Store screenshots with a per-app Maestro flow, in Xcode's device set (Maestro cannot see Simlock's), one job at a time ([steps](mobile-run/store-screenshots.md)). Never delete or `--replace` existing store screenshots without Eric's go (guarded), and never submit for review.

## Gotchas

More in [script details](mobile-run/details.md#gotchas).

- After a device close or T3 restart, commands stop with "device command … is gone": `device_open` again, `up --device <new command>`, sign in again.
- Wait with `$R ad wait …`, not `sleep`, which the harness blocks.
