---
type: standard
kind: platform
version: 1.0.0
applies_to: [mobile]
description: How run-mobile.mjs picks ports, keeps private state, signs in and installs the dev client, and its smaller gotchas.
---

# run-mobile.mjs details

Details for the [mobile run standard](../mobile-run.md).

## Ports

- When another checkout's Metro or any other process holds the base port, `up` moves to the next free port (up to +20) and later commands reuse it.
- Each `up` checks the saved port again, so a port another checkout took mid-session is skipped. It reuses a port only when every listener there is this checkout's Metro and answers `/status`.
- When the Metro an earlier `up` started is slow to answer, `up` waits up to 30 seconds and then stops instead of starting a second Metro. When a non-Metro process from this checkout holds the port, the message says so.
- `RUN_MOBILE_PORT` pins a port and fails if it is taken.

## State

The script keeps the device command, port, Metro process ids and log in a directory under the Mac's private temporary folder (`state` prints it; `RUN_MOBILE_STATE` moves it). Every command stops when the directory or the saved `device` file is a symbolic link, belongs to another account or is writable by group or others, or when another account can replace the directory through a parent. The error names the path and the fix; the script never changes permissions on existing paths.

## Simlock

T3 leases through the Simlock host in Settings → Devices (Labs: Simlock device hosts). Simlock (Callstack) creates each simulator from a settled copy of the model; a lease nobody renews expires on its own. The cap is `simlock` `capacity` `{"strategy":"fixed","config":{"maxRunning":4}}`, sized for up to 6 T3 threads on the 36 GB Mac Studio. Stock simulators in Xcode's default set are Eric's; agents leave them alone.

## Dev client

- A lease starts with no apps; `up` installs the newest `.app` whose `CFBundleIdentifier` is `bundleId` (DerivedData `Debug-iphonesimulator`, `~/Developer/.builds/<repo>/`, or `RUN_MOBILE_APP=/path/App.app`) through the device command.
- `devbuild:ios --build-only` builds into DerivedData and stops: it installs nothing and boots no simulator, since a Simlock simulator is outside Xcode's device set.
- For an Xcode simulator or a connected iPhone, `devbuild:ios --no-bundler` installs without opening the app or starting Metro. Start Metro from the mobile package with the printed command, then press Shift+i for the same Xcode simulator or scan the QR code on the device. `up` targets a separate Simlock lease.

## Sign-in and language

- Simulators copy the Mac's language (Dutch). `up` launches the app with `-AppleLanguages (en)` unless `--lang nl`, so no reboot is needed; the system UI stays Dutch.
- `signin` finds the submit button by the `sign-in-submit` testID, else by its English or Dutch label (`SIGN_IN_LABELS`); add the label there when an app gains a language.
- Without `--email`, `signin` first presses a dev sign-in shortcut (testID `dev-sign-in` or `welcome-dev-sign-in`, `DEV_SIGN_IN_IDS`) when shown, as on Gather's welcome screen; otherwise it signs in on the pre-filled form and waits for the tab bar. A welcome screen whose Sign in opens the form is handled: `signin` opens it and waits for `sign-in-submit`.

## Gotchas

- Refs such as `@e12` go stale after any action; use `label="…"` selectors or the `@eN~sNNN` form from the latest diff.
- `up` opens the dev client with `disableOnboarding`, `disableFab` and `disableAutoLaunch`, so the dev menu doesn't cover header buttons.
- `ss` captures device pixels (3x); use `--pixel-density 2` on an iPad. It stops after 30 seconds (`RUN_MOBILE_SS_TIMEOUT=<seconds>`).
- `up --clear` and `--env` need `down` first when Metro is running.
- In an app, Biome skips `scripts/run-mobile.mjs` and `scripts/store-screenshots.mjs` like other synced scripts (`"!scripts/run-mobile.mjs"`, `"!scripts/store-screenshots.mjs"` in `biome.json` `files.includes` where `scripts/**` is included).
