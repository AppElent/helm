# 0001: Platform parity

Status: accepted (30 Nov 2026, APP-1047)

## Decision

Web and iPhone are equal. Helm shows one person what is waiting for them; that person decides at a desk and on the go, so every product feature lands on both, unless its entry in [features.ts](../../packages/core/src/features.ts) says otherwise.

- **Web** (TanStack Start on a Cloudflare Worker): the full inbox at a desk.
- **iPhone** (Expo, iOS only for now): the same inbox, quick decisions on the go, notifications later.

## Floor in the scaffold

The scaffold ships sign-in and language on both platforms. These floor features were `pending-port` with no platforms, and come before Helm opens beyond the invite list:

- **Sign-up:** Helm is invite-only. People use an existing AppElent account, and `HELM_ALLOWED_USER_IDS` admits them.
- **Password reset:** sign-in is by email code, so there is no Helm password.
- **Account and profile editing:** Instellingen shows the signed-in account; editing comes with APP-1049.
- **Account deletion and data export:** done (APP-1953). Instellingen, Account, on both platforms: download everything Helm stores as JSON, and delete your Helm data after a recent sign-in. The shared AppElent account stays; the account portal (APP-483) deletes it.
- **Theme:** both apps follow the system setting; a manual choice comes later.
- **Privacy page:** done (APP-1953). `/privacy` on the web, public, and the same text on iOS, linked from sign-in and Instellingen, Account.
