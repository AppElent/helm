---
type: standard
kind: platform
description: Read before running, driving, or screenshotting an app's mobile build on an iOS simulator.
version: 3.2.0
applies_to: [mobile]
---

# Running the mobile app on a simulator

Every app runs its Expo dev client on a simulator the same way: `node scripts/run-mobile.mjs`, synced from developer-home. No app keeps its own simulator driver (Eric, 18 Nov 2026).

## Rules

- **One script, one config.** `scripts/run-mobile.mjs` is synced like the other toolkit scripts; never edit it in an app. Each app only declares `runMobile` in `apps/mobile/package.json`:

  ```json
  "runMobile": { "bundleId": "com.appelent.foundry.dev", "port": 8090 }
  ```

  `bundleId` is the development variant. Each app has its own base port: Foundry 8090, Fairway 8091, Gather 8092, Arcade Club 8093. When another checkout's Metro or any other process holds it, `up` moves to the next free port (up to +20) and later commands reuse it. Each `up` checks the saved port again, so a port another checkout took mid-session is skipped, and reuses a port only when every listener there is this checkout's Metro and answers `/status`. When the Metro an earlier `up` started is slow to answer, `up` waits up to 30 seconds and then stops instead of starting a second Metro; when a non-Metro process from this checkout holds the port, the message says so. `RUN_MOBILE_PORT` pins a port and fails if it is taken.
- **Devices come from Simlock, through T3.** Lease a simulator with T3's `device_list` and `device_open` on the **Simlock** host (device ids `simlock:ios:<model>`; `iPhone 17 Pro` unless the task needs another model). `device_open` returns an `agent-device` command bound to that device; pass it to `up --device <command>` (or set `RUN_MOBILE_DEVICE`). Every later command reuses it. Never lease from the **This machine** host: those are Xcode's stock simulators, which Eric uses.
- **Drive only through that command.** `run-mobile.mjs ad …`, `signin` and `ss` run it, so Eric can watch in T3's Device panel. Simlock's simulators live in their own device set: `xcrun simctl`, Maestro and a plain `agent-device` cannot see them. Never use the Claude desktop app's iOS Simulator tool or computer use on Simulator ([agent permissions](agent-permissions.md#driving-simulators-unattended)).
- **Return the device.** Run `down`, then `device_close` with `shutdown: true`, before the thread ends, also after a failed `up`. Simlock wipes and deletes a returned simulator; a lease nobody renews expires on its own.
- **Private state.** The script keeps the device command, port, Metro process ids and log in a directory under the Mac's private temporary folder (`state` prints it). `RUN_MOBILE_STATE` moves it; use a directory only your account can write to. Every command stops when the directory or the saved `device` file is a symbolic link, belongs to another account or is writable by group or others, or when another account can replace the directory through a parent. The error names the path and the fix; the script never changes permissions on existing paths.
- **Backend check.** `up` stops when the bundle Metro serves inlines a different `EXPO_PUBLIC_CONVEX_URL` than `apps/mobile/.env.local` (and `.env`). Make no writes until `backend` passes. The check prints only Convex origins: bundles inline the test user's password, so never grep or print a bundle.

## Simulators on the Mac

Simlock (Callstack, `npm i -g simlock`, started at login) owns every agent simulator. It creates one per lease from a settled copy of the model, wipes and deletes it when the lease ends, and queues requests when the Mac is full. T3 leases from it through the Simlock host in Settings → Devices (Labs: Simlock device hosts).

- **Boot cap.** Simlock's `capacity` is `{"strategy":"fixed","config":{"maxRunning":4}}` (Eric, 21 Nov 2026: up to 6 T3 threads on the 36 GB Mac Studio, 3–4 GB per booted simulator). A thread over the cap waits in Simlock's queue; it never boots a simulator another way. Change the cap only with `simlock config set capacity …` and a daemon restart.
- **No cleanup by hand.** Never run `simlock release --all`, `simlock nuke` or `simctl` against `~/.simlock/devices`. `simlock status` shows the leases; `simlock doctor` checks the install, including agent-device 0.21.40 or later.
- **Stock simulators** in Xcode's default set are Eric's. Agents leave them alone.

## Commands

```bash
R="node scripts/run-mobile.mjs"       # from the repo root of the thread that leased the device
$R up --device <command from device_open>   # install the dev client, Metro, open the app in English
$R up --lang nl                        # Dutch app (en is the default)
$R up --clear --env KEY=VALUE          # Metro without cache / with extra env (down first if running)
$R signin                              # dev shortcut if the app has one, else Sign in / Inloggen on a pre-filled form; wait for the tab bar
$R signin --email E --password P       # another user (throwaway users for destructive flows)
$R ad snapshot -i                      # accessibility tree with @refs
$R ad press 'label="Settings"' --settle
$R ad wait text "Saved" 20000          # assert; exit 1 on timeout
$R ss ~/Developer/.screenshots/APP-123/ios-home-390-light.png   # device pixels (3x); --pixel-density 2 on an iPad; stops after 30s (RUN_MOBILE_SS_TIMEOUT=<seconds>)
$R reload | logs 40 | backend | state
$R down                                # stop our Metro and forget the device; then device_close (shutdown: true)
```

## Dev client

A lease starts with no apps installed, so `up` installs the newest `.app` whose `CFBundleIdentifier` is `bundleId`, from Xcode DerivedData (`Debug-iphonesimulator`) or `~/Developer/.builds/<repo>/`, or the build `RUN_MOBILE_APP=/path/App.app` names. It installs through the device command.

Build one with `devbuild:ios --build-only`, the script every app copies from the [mobile baseline](mobile-baseline.md#local-ios-builds). `--build-only` builds into DerivedData and stops: it installs nothing and boots no simulator, since a Simlock simulator is outside Xcode's device set. On a checkout with no build yet, `up` stops with "no dev client build"; build, then run `up` again:

```bash
node scripts/run-mobile.mjs up --device <command>     # stops if there is no build
pnpm --filter ./apps/mobile devbuild:ios --build-only
node scripts/run-mobile.mjs up                        # installs the new build and opens it
```

Never build with plain `expo run:ios`: in an app with a watch target it picks the watch product or a widget instead of the phone app ([why](mobile-baseline.md#local-ios-builds)). After native or config-plugin changes, rebuild, `down`, close the device, and lease a fresh one.

For an Xcode simulator or a connected iPhone, `devbuild:ios --no-bundler` installs without opening the app or starting Metro. From the mobile package directory, start Metro with the printed command. Press Shift+i to select the same Xcode simulator, or scan the QR code on the connected device. `up` targets a separate Simlock lease.

## Store screenshots

App Store screenshots come from the same dev client, driven by a per-app Maestro flow (APP-62). `scripts/store-screenshots.mjs` is synced like `run-mobile.mjs` (Biome skips it the same way); before an app has it, run developer-home's copy. From the app repo root:

```bash
node scripts/store-screenshots.mjs --issue APP-123 --name <app> [--devices iphone,ipad] [--langs en,nl] [--keep]
```

- **Exception: Xcode's device set.** Maestro cannot see Simlock's simulators, so this script still claims its two simulators with `~/.agents/bin/sim` in Xcode's default set, outside Simlock's cap. Run one store-screenshots job at a time; `pnpm simulators prune` deletes leftover `agent-*` simulators.
- **What it does.** Claims a 6.9" iPhone (iPhone 17 Pro Max, 1320x2868) and a 13" iPad (iPad Pro 13-inch M5/M4, 2064x2752) with `sim claim ios store-<device> "<device type>"`, starts its own Metro on the app's port (or the next free one), and per device and language sets `AppleLanguages`/`AppleLocale`, reboots, sets light appearance and the 9:41 status bar, reinstalls the dev client, opens it on Metro with the dev-launcher flags, and runs the flow. It checks every PNG for the store size, flattens it to RGB (App Store Connect rejects alpha), paints over iPadOS window chrome (the app name beside the date and the resize grabber), writes contact sheets, stops Metro and releases the simulators (`--keep` keeps them).
- **Output.** `~/Developer/.screenshots/<ISSUE>/<name>/<iphone-6.9|ipad-13>/<en-US|nl-NL>/NN-<screen>.png` and `contact-<device>.png`. Review the contact sheets before uploading.
- **The app's flow.** `apps/mobile/.maestro/store-screenshots.yaml` takes the shots with `takeScreenshot: NN-<screen>` (names sort into store order, 5 to 6 per device). `apps/mobile/.maestro/store-screenshots.json` holds the labels it taps per language (`{"languages": {"en": {"L_BACK": "Back", …}, "nl": {…}}}`), passed as `maestro -e`. The system back button is `Back` / `Vorige`. Use guest-playable, offline screens; wait for each screen's own text before `takeScreenshot` so no push animation is caught. State in the keychain survives a reinstall, so handle "continue saved game" prompts.
- **Screens to avoid.** Third-party names and marks: Hitster in Arcade Club (Music Timeline is fine), Open Food Facts in Foundry, any other brand or partner name. Also test users or emails, dev labels, LogBox error toasts, and screens that write to the backend (in Arcade, dice tables against the computer create a Convex table and fail when the dev deployment lags).
- **Upload.** Separate and explicit: read the sets first (`asc screenshots list --app <ID> --version <v>`), never delete or `--replace` existing screenshots without Eric's go, then `asc screenshots upload --version-localization <ID> --path <folder> --device-type IPHONE_67` (6.9" shots) or `IPAD_PRO_3GEN_129` (13" iPad) and confirm every asset reports `COMPLETE`. Never submit for review. `--replace` deletes the old set before it uploads, so a failed upload leaves the set partial: rerun the same upload with `--skip-existing` (no `--replace`) to fill it in (18 Nov 2026).

## Gotchas

- T3 accepts `install` for a lease only from the folder of the thread that opened it: run `run-mobile.mjs` from that thread's repo root.
- The device command disappears when the device closes or T3 restarts. Commands then stop with "device command … is gone": call `device_open` again and rerun `up --device <new command>`; the new lease is a fresh simulator, so sign in again.
- Refs such as `@e12` go stale after any action; use `label="…"` selectors or the `@eN~sNNN` form from the latest diff.
- Simulators copy the Mac's language (Dutch). `up` launches the app with `-AppleLanguages (en)` unless `--lang nl`, so the app's language is set without a reboot; the system UI around it stays Dutch. `signin` finds the submit button by the `sign-in-submit` testID, else by its English or Dutch label (`SIGN_IN_LABELS`), so it works in both; add the label there when an app gains a language. Without `--email`, it first presses a dev sign-in shortcut (testID `dev-sign-in` or `welcome-dev-sign-in`, `DEV_SIGN_IN_IDS`) when the screen shows one, as Gather's welcome screen does instead of pre-filling the form. A welcome screen whose Sign in opens the form is handled: `signin` opens it and waits for `sign-in-submit`.
- `up` opens the dev client with `disableOnboarding`, `disableFab` and `disableAutoLaunch` so the dev menu doesn't cover header buttons.
- Wait with `$R ad wait …`, not `sleep`, which the harness blocks.
- Many Metros run at once; `up` never reuses or stops another checkout's Metro.
- In an app, Biome skips `scripts/run-mobile.mjs` and `scripts/store-screenshots.mjs` like the other synced toolkit scripts (`"!scripts/run-mobile.mjs"`, `"!scripts/store-screenshots.mjs"` in `biome.json` `files.includes` where `scripts/**` is included).

## Migration

From 3.1: commands stop when the state directory is not private. The default directory needs no change; point `RUN_MOBILE_STATE`, if set, at a directory only your account can write to. Apps only need to sync the script.

From 3.0: `--no-bundler` installs without launching. Apps only need to copy the updated `devbuild-ios.mjs` template into `apps/mobile/scripts/`.

From 2.5: devices come from Simlock through T3's `device_open`, not from `~/.agents/bin/sim`. `up` needs `--device <command>` (or `RUN_MOBILE_DEVICE`); `release` and `udid` are gone, and `down` no longer returns the simulator: call `device_close` (`shutdown: true`) after it. Build the dev client with `devbuild:ios --build-only` (mobile baseline 4.2). The boot cap, orphan check and `sim-pool-*` pool rules are replaced by Simlock's capacity. The Mac needs Simlock (`simlock doctor` clean) and the Simlock host in T3; apps sync the script and the `devbuild-ios.mjs` template, and drop references to `release` or `udid` from their own docs.

From 2.4: the dev client is built with `devbuild:ios`, from the `devbuild-ios.mjs` template, never with plain `expo run:ios`; adopt it as the [mobile baseline](mobile-baseline.md#migration) describes.

From 2.3: `signin` uses a dev sign-in shortcut when the app shows one (Gather), and `release` hands the simulator to another tool such as T3's device command. Apps only need to sync the script.

From 2.3: `up` waits for its own slow Metro instead of starting a second one, and judges every listener on a port. Apps only need to sync the script.

From 2.2: `up` no longer reuses a non-Metro server started from `apps/mobile`; it takes the next port, or fails on a pinned one. Apps only need to sync the script.

From 2.0: `signin` works on a Dutch simulator too. Apps only need to sync the script; giving the sign-in submit button `testID="sign-in-submit"` (Foundry, Fairway and Arcade already do) makes it independent of language.

From 1.2: simulator hygiene is new. Agents obey `MAX_BOOTED_IOS_SIMULATORS` (4), check for and shut down orphan booted simulators before booting, and shut theirs down when done. The relied-on "claim creates a per-checkout simulator, release deletes it" is replaced by the fixed `sim-pool-*` pool with shutdown; `sim claim`, `sim release` and `run-mobile.mjs` keep their current behavior until a follow-up points them at the pool. Apps need no change.
