# Melden: report a problem or suggest an improvement (APP-1834)

Decided by the owner on 24 Dec 2026 under the factory's Decisions rule: both directions were cheap to change, so no Helm design card.

## Where Melden sits

- **Web:** a **Melden** row in the navigation, just above **Instellingen**, with Lucide `message-square-warning`. The navigation is the desktop sidebar and the narrow-screen menu, so every signed-in page reaches it. The Settings row stays, now called **Probleem of idee melden**.
- **iOS:** a ••• button (`ellipsis.circle`) at the right of the item screen's navigation bar. Its **Melden** submenu holds **Probleem** and **Verbetering**, each with a one-line subtitle. The Settings row and shake stay.

## How the kind is chosen

Sentry's feedback form has no category field, so Helm asks before it opens.

- **Web:** a small dialog, **Wat wil je melden?**, with two large choices: **Probleem** (`triangle-alert`, "Iets werkt niet of klopt niet.") and **Verbetering** (`lightbulb`, "Een idee om Helm beter te maken."), plus **Annuleren**.
- **iOS item menu:** the submenu itself is the choice, so it takes one tap fewer than a sheet after the menu.
- **iOS Settings row:** an action sheet with the same two choices.
- **Shake:** asks nothing and reports a **Probleem**. Shaking is how people report something broken; asking first would add a step to the quickest path.

Sentry's form then opens titled for the choice: **Probleem melden** / "Wat ging er mis?", or **Verbetering voorstellen** / "Wat kan er beter?".

## What a report carries

These are tags on the feedback event only, never on the Sentry scope, so later errors do not inherit them (`packages/core/src/feedback.ts`). They are set in the client's `beforeSendFeedback` hook, which Sentry runs synchronously inside `captureFeedback`. The context stays until the form closes or sends, so a failed submit that is retried keeps its tags. The iOS form provider replaces the integration's `onFormClose`, so Helm never learns of a close there. Instead, every way in sets the context afresh: the item menu, the Settings row, and a shake (Helm listens to Sentry's shake event). A shake while a report is in progress only shows that report again, so it keeps its kind: while its form is open, while its screenshot button waits (however the form shows again, that button is hidden), and from the tap until Sentry shows the form again after capturing. A show while the form still slides away waits for that slide, so the slide never removes the form just shown. A language change keeps the open report's kind in its title. On web, a callback that arrives late from the last report never clears the next one. On a phone-width browser, the menu closes before the form opens, so a screenshot shows the page being reported; the kind dialog and its fallback sit outside the menu, so they stay visible after it closes.

| Tag | Value |
| --- | --- |
| `feedback_kind` | `problem` or `improvement` |
| `feedback_entry` | `menu` (web navigation), `settings`, `item` (iOS item menu) or `shake` |
| `route` | the route template, such as `/i/$itemId` (web) or `/item/[id]` (iOS); never the URL itself |
| `item_id` | the open item's id, when sent from an item page and shaped like an id (letters, digits, `-`, `_`); an email or other text in the URL is dropped |

The user is the Clerk id, as before. The web screenshot button stays.

## Considered and dropped

- **A custom field inside Sentry's form:** the web SDK has no select field, and the React Native form has no custom fields at all.
- **Melden in the web header:** wide screens have no header, only the sidebar. A header button just for narrow screens would place the entry differently on each width.
