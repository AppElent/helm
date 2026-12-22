---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, mobile]
description: Credential field rules and checks so password managers offer, fill, save, and update logins on every account screen.
---

# Password managers

Rules for [password managers](../auth.md#password-managers) in the authentication standard.

## Rules

iCloud Keychain, Google Password Manager, 1Password and similar managers must offer, fill, save, and update credentials on every account screen.

- Mark every credential field. Web: `autocomplete` `username` on the email or username field, `current-password` on sign-in and on the current field of change password, `new-password` on sign-up, reset, and the new field of change password, `one-time-code` on code fields. Native: the same `autoComplete` values plus iOS `textContentType` `username`, `password`, `newPassword`, or `oneTimeCode`.
- Every form that sets a password names the account. Web: put the copied [`UsernameHint`](examples/web/UsernameHint.tsx) in the form. Native: show the email as a read-only field with `textContentType="username"` above the password fields, on the reset step and on change password.
- Keep each flow in its own form or screen with a real submit. Native change password gets its own pushed screen: iOS AutoFill reads an inline current and new password pair as two new passwords and clears both without `onChangeText` when the strong-password offer is declined.
- AutoFill can set a native field without `onChangeText`. Also sync each credential field from `onEndEditing`, and submit the field's latest text: the keyboard's return key submits its own event text, and the primary button stays enabled while a credential field is focused, blurs it, and submits from that field's `onEndEditing`. Test a button press before `onEndEditing`.
- **Default:** native new-password fields pass iOS `passwordRules` matching the Clerk instance's password policy (`minlength: 8;` for Clerk's default), so generated passwords pass Clerk.
- Never block paste into credential fields, and never split a password over several inputs.

## Verify

For password managers, on an iOS build with iCloud Keychain on, and in Safari and Chrome on the web: sign up and accept the save prompt, sign out and sign in from the AutoFill bar, reset the password and confirm the manager updates the existing entry instead of adding one, change the password the same way, and fill an emailed code from the keyboard suggestion. Decline the strong-password offer once on each new-password field and confirm the fields keep their values.
