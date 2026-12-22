---
type: standard
kind: platform
version: 1.0.0
applies_to: [mobile]
description: Steps to capture App Store screenshots with store-screenshots.mjs and a per-app Maestro flow, and to upload them.
---

# Store screenshots

Steps for the [mobile run standard](../mobile-run.md#store-screenshots).

App Store screenshots come from the dev client, driven by a per-app Maestro flow. `scripts/store-screenshots.mjs` is synced like `run-mobile.mjs`; before an app has it, run developer-home's copy. From the app repo root:

```bash
node scripts/store-screenshots.mjs --issue APP-123 --name <app> [--devices iphone,ipad] [--langs en,nl] [--keep]
```

- **Xcode's device set.** Maestro cannot see Simlock's simulators, so the script claims its two simulators with `~/.agents/bin/sim` in Xcode's default set, outside Simlock's cap. Run one job at a time; `pnpm simulators prune` deletes leftover `agent-*` simulators.
- **What it does.** Claims a 6.9" iPhone (iPhone 17 Pro Max, 1320x2868) and a 13" iPad (iPad Pro 13-inch M5/M4, 2064x2752) with `sim claim ios store-<device> "<device type>"` and starts its own Metro on the app's port (or the next free one). Per device and language it sets `AppleLanguages`/`AppleLocale`, reboots, sets light appearance and the 9:41 status bar, reinstalls the dev client, opens it on Metro with the dev-launcher flags, and runs the flow. It checks every PNG for the store size, flattens it to RGB (App Store Connect rejects alpha), paints over iPadOS window chrome (the app name beside the date, the resize grabber), writes contact sheets, stops Metro and releases the simulators (`--keep` keeps them).
- **Output.** `~/Developer/.screenshots/<ISSUE>/<name>/<iphone-6.9|ipad-13>/<en-US|nl-NL>/NN-<screen>.png` and `contact-<device>.png`. Review the contact sheets before uploading.
- **The app's flow.** `apps/mobile/.maestro/store-screenshots.yaml` takes the shots with `takeScreenshot: NN-<screen>` (names sort into store order, 5 to 6 per device). `apps/mobile/.maestro/store-screenshots.json` holds the labels it taps per language (`{"languages": {"en": {"L_BACK": "Back", …}, "nl": {…}}}`), passed as `maestro -e`. The system back button is `Back` / `Vorige`. Use guest-playable, offline screens, and wait for each screen's own text before `takeScreenshot` so no push animation is caught. Keychain state survives a reinstall, so handle "continue saved game" prompts.
- **Screens to avoid.** Third-party names and marks: Hitster in Arcade Club (Music Timeline is fine), Open Food Facts in Foundry, any other brand or partner name. Also test users or emails, dev labels, LogBox error toasts, and screens that write to the backend (in Arcade, dice tables against the computer create a Convex table and fail when the dev deployment lags).
- **Upload.** Separate and explicit. Read the sets first (`asc screenshots list --app <ID> --version <v>`); never delete or `--replace` existing screenshots without Eric's go. Then `asc screenshots upload --version-localization <ID> --path <folder> --device-type IPHONE_67` (6.9") or `IPAD_PRO_3GEN_129` (13" iPad), and confirm every asset reports `COMPLETE`. Never submit for review. `--replace` deletes the old set before uploading, so a failed upload leaves it partial: rerun the same upload with `--skip-existing` (no `--replace`) to fill it in.
