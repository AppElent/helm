# Image viewer (APP-1836)

An item's screenshots open in Helm, not in a new tab. Decided by the owner under the factory's Decisions rule (one clear direction, easy to change); no canvas round. Result screenshots: [image-viewer/result/](image-viewer/result/).

## Order

One list for both apps: `itemImages` in `packages/core/src/rich-text.ts`, the same list the Voorbeeld gallery shows (inline `![alt](url)` in the details, then image links, without duplicates). The viewer opens at the clicked image and stops at the first and last (`stepImage`); it never wraps.

## Web

- A native modal `<dialog>`, full screen on a near-black surface: focus is trapped, the app's shortcuts pause (`dialog[open]`), and it starts on Sluiten.
- Top bar: caption, "Afbeelding 2 van 4" (only with more than one image), Open origineel, Sluiten.
- Round previous and next buttons at the sides, gone at the ends and for a single image. ← and → step, Esc closes, a click beside the image closes. The hint "← en → bladeren, Esc sluit" shows only on devices with hover.
- On close, focus goes back to the image that opened it.

## iOS

- A full-screen modal on black: a paging horizontal scroll view, each page its own scroll view with pinch zoom up to 4×. No new dependency.
- Top bar: Sluiten (xmark), caption and position, Open origineel (safari). Bottom bar: previous and next, for VoiceOver and one-handed use, disabled at the ends and hidden for one image.

## Both

- The image loads with the same plain image request as inline, so a GitHub image that loads inline loads here.
- A failed image shows "Deze afbeelding laadt niet." with Open origineel.
- The thumbnails' own small "open" link (web) stays, labelled Open origineel.
