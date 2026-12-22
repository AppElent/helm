# Link preview: final design companion

APP-1944, 22 Dec 2026. Built from [link-preview_round1.html](link-preview_round1.html) without a design card: under the factory rules of 22 Dec 2026 (developer-home #374) a card is only for two good directions that are hard to change later, and this is UI only. Eric adjusts afterwards. Renders of the study: [link-preview/](link-preview/); the built result: [link-preview/result/](link-preview/result/).

## Behaviour

- A Linear issue or GitHub PR in Links opens its preview first, when the user has an active issues connection for that provider. Without one, or when Helm cannot read the link (another workspace, no access, an error), the link opens directly.
- iOS: a form sheet (`/voorbeeld`, detents 0.6 and full, grabber). Links open in the Linear or GitHub app through universal links, never in the in-app browser; other web links still use the in-app browser.
- Web: a popover under the row. Enter opens, Esc or a click outside closes. ⌘/Ctrl-, Shift-, Alt- and middle-click open the tab directly. The keys hint is hidden on touch screens.
- Fields: issue — status, assignee, project, priority; PR — status, checks, review, commit.
- "Open in Linear/GitHub" and "Copy link". The open button is a real link on web, so the browser never blocks it.
- Open and copy use the link as the item has it (a PR's /files, a comment anchor), not the provider's canonical URL.
- When iOS refuses a Linear or GitHub link (in practice never: Safari takes any https link), it opens in the in-app browser instead of doing nothing.
- Previews are cached per session for two minutes; a second open within that time shows at once.

## Deviations from the study

- Web: when the preview cannot be read, the popover shows only the open button instead of closing, because a browser blocks a tab opened after an async read.
- iOS: the loading state shows "…" placeholders in the field rows instead of a skeleton.

## Copy

The strings live in `messages.item.refPreview` in [packages/core/src/messages/item.ts](../../packages/core/src/messages/item.ts).
