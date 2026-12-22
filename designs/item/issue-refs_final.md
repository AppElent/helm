# Issues at a glance: final design companion

APP-1993, 22 Dec 2026. Built straight from the issue's scope without a study or design card: it is UI only, reuses existing parts (row chip, Links list, the APP-1944 link preview) and is easy to change afterwards. Screenshots of the result: [issue-refs/result/](issue-refs/result/).

## Behaviour

- **Row (web and iOS):** the linked issues come first in the meta line, as one mono chip with the first key and a count of the rest: "APP-1449 +3". Duplicate keys count once. A row without an issue shows no ID; "Copy ID" still copies the item's ID.
- The row title drops a leading "APP-1449:" only when that key is the chip's first key.
- Screen readers read the chip as "Issues APP-1449 and 3 more" ("Issues APP-1449 en nog 3").
- On iOS the chip may take at most 60% of the meta line and never shrinks; the app name truncates first. It stays visible at the largest accessibility text size.
- **Item page:** an "Issues" block directly under the question (hidden while a prompt is shown), with key, status and title per issue. A tap opens the existing preview (popover on web, sheet on iOS); without a preview the link opens directly. Issues no longer appear in Links; Links disappears when issues were its only entries.
- **Data:** titles and statuses come from `refPreview` and its per-session cache, read only for the open item and only for issues with an active connection. The title line has a fixed height, so filling it in never moves the answer buttons. A failed read keeps the key and link and shows "Title and status unavailable".
- **Search** matches every linked issue key, not only the first.

## Copy

The strings live in `messages.item.issueRefs` in [packages/core/src/messages/item.ts](../../packages/core/src/messages/item.ts).
