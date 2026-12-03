# Helm app icon: final

Approved by Eric on 3 Dec 2026 (APP-1085). Build from this companion and the SVG sources in this folder. Use [icon_final.html](icon_final.html) as the visual reference. The deciding round is [icon_round1.html](icon_round1.html), also at [claude.ai](https://claude.ai/artifact/A4akn8qDVfJPNUoEzbXYDp).

## Decisions

| Question | Decision | Rejected |
| --- | --- | --- |
| Tile | **A Nacht:** a dark tile with a diagonal gradient from `#232830` to `#0E1013` and an amber wheel `#F2A93B`. This is the logo on the design canvas. | B Amber (amber tile, ink wheel), C Papier (light tile, ink wheel) |
| Wheel drawing | **Two drawings of the same wheel.** At 60 px and up, the spokes run through the rim. At 32 and 16 px, the wheel has only the handles, a heavier stroke and a filled hub. | The canvas logo at every size; spokes at every size |
| Splash | **The wheel alone**, 120 pt wide and centred, on `#F5F6F8` (light) and `#0E1013` (dark). | The whole rounded tile |
| Web sidebar brand block | **Unchanged.** The amber block from APP-1046 stays. | Matching the sidebar block to tile A |

The in-app logo (web sidebar, widget, canvas header) stays the `i-helm` symbol from [helm_final.md](../helm_final.md). This icon applies only to the home screen, the splash and the browser.

## Geometry

Every source uses the 24-unit grid of the `i-helm` symbol, centred at (12, 12):

- **Rim:** a circle with r 6.2.
- **Hub:** a filled circle with r 2.3.
- **Spokes (large drawing):** eight lines at 45° steps, from r 2.3 to r 9.8. The stroke is 2.2 with round caps. The tile is 32 units (viewBox `-4 -4 32 32`), so the wheel fills about 69% of it.
- **Handles (small drawing):** eight lines from r 5.8 to r 9.8, with stroke 3 and round caps. The tile is 26 units (viewBox `-1 -1 26 26`).
- **Rounded tiles:** the corner radius is 22.37% of the side.

## Sources and exports

| Source | Export to | Size | Notes |
| --- | --- | --- | --- |
| [icon-app.svg](icon-app.svg) | `apps/mobile/assets/images/icon.png` | 1024×1024 | iOS app icon. Square and full-bleed, with no transparency and no baked rounded corners. |
| [icon-app.svg](icon-app.svg) | `public/apple-touch-icon.png` | 180×180 | Square; iOS rounds the corners. |
| [icon-app-rounded.svg](icon-app-rounded.svg) | `public/pwa-192x192.png`, `public/pwa-512x512.png` | 192, 512 | Rounded tile with a transparent outside. |
| [maskable.svg](maskable.svg) | `public/maskable-icon-512x512.png` | 512×512 | Full-bleed. The wheel reaches 34% of the side from the centre, inside the 40% safe zone. |
| [favicon.svg](favicon.svg) | `public/favicon.svg` (copy) and `public/favicon.ico` | ico 48×48 | The small drawing. Put 16, 32 and 48 in the ico. |
| [splash-icon.svg](splash-icon.svg) | `apps/mobile/assets/images/splash-icon.png` | 1024×1024 | The wheel on a transparent background. |
| [icon-app-dark.svg](icon-app-dark.svg) | `apps/mobile/assets/images/icon-dark.png` | 1024×1024 | Optional iOS 18 dark variant: a transparent background, and iOS draws the dark tile. |
| [icon-app-tinted.svg](icon-app-tinted.svg) | `apps/mobile/assets/images/icon-tinted.png` | 1024×1024 | Optional iOS 18 tinted variant: a white wheel on black. |

Export the PNGs with a deterministic tool, such as `rsvg-convert` or a Playwright screenshot of the SVG at the target size. Check that `icon.png` has no alpha channel.

## Wiring

### iOS (`apps/mobile/app.json`, Expo SDK 58)

- `expo.icon`: `./assets/images/icon.png`.
- If SDK 58 supports the iOS 18 variants, set `expo.ios.icon` to `{ "light": "./assets/images/icon.png", "dark": "./assets/images/icon-dark.png", "tinted": "./assets/images/icon-tinted.png" }`. Otherwise, use `icon` alone. See the runtime questions below.
- Add the `expo-splash-screen` plugin:

  ```json
  ["expo-splash-screen", {
    "image": "./assets/images/splash-icon.png",
    "imageWidth": 120,
    "resizeMode": "contain",
    "backgroundColor": "#F5F6F8",
    "dark": { "image": "./assets/images/splash-icon.png", "backgroundColor": "#0E1013" }
  }]
  ```

### Web (`public/` and `src/routes/__root.tsx`)

- `public/manifest.webmanifest`, from `docs/standards/pwa/templates/manifest.webmanifest`:
  - `name` and `short_name` are "Helm", and `start_url` is "/".
  - `display` is "standalone".
  - `theme_color` and `background_color` are both `#0E1013`.
  - `icons` holds pwa-192, pwa-512 and maskable-512 (`"purpose": "maskable"`).
- `head().links`, as Gather does:
  - `{ rel: "manifest", href: "/manifest.webmanifest" }`
  - `{ rel: "icon", href: "/favicon.ico", sizes: "48x48" }`
  - `{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }`
  - `{ rel: "apple-touch-icon", href: "/apple-touch-icon.png" }`
- `head().meta`: `theme-color` `#F5F6F8` with `media="(prefers-color-scheme: light)"`, and `#0E1013` with `media="(prefers-color-scheme: dark)"`. These are the page backgrounds from the tokens.

## States to verify

1. iPhone home screen on a light and a dark wallpaper, with and without the badge.
2. iOS 18 appearances: default, dark and tinted. Tinted applies only when the variants are wired.
3. The splash in light and dark mode, with no jump to the Nu screen.
4. The browser tab at 16 px in a light and a dark browser theme.
5. `apple-touch-icon` from "Add to Home Screen" in Safari.
6. The PWA install icon and the maskable crop, in Chrome DevTools › Application › Manifest.

## Open runtime questions

- **iOS 18 dark and tinted variants:** check that Expo SDK 58 accepts `ios.icon` as a `{ light, dark, tinted }` object. If it does not, ship only `icon` and leave the variants for a follow-up.
- **iOS 26 Icon Composer (`.icon`, Liquid Glass):** out of scope. The flat PNG is enough for now.
