---
name: kindle-setup
description: Configure and verify the local Kindle delivery capability for the current Windows or macOS user across QQ Mail and Gmail / Google Workspace. Use for first-time setup, SMTP reauthorization, Kindle address or approved-sender changes, capability states other than ready, or repair after kindle capability reports a problem.
---

# Kindle Setup

Deploy the capability only after a real Kindle device or Kindle app receives the test book. Keep the agent in control of the workflow; use the CLI for protected secret entry, delivery, and machine-readable state.

## Start

1. Run `kindle --json capability`.
2. If `data.state` is `ready`, report that setup is already complete and route document sending to `$send-to-kindle`.
3. If `data.state` is `awaiting_device_confirmation`, do **not** restart provider setup from scratch: run `kindle --json jobs` to find the latest `provider_accepted` `setup_test` job ID, ask the user to check their Kindle or Kindle app for `Kindle for Agents Connection Test`, and once they confirm receipt run `kindle --json confirm <jobId>` and `kindle --json capability`.
4. Otherwise select the sender mail provider (`gmail` or `qq`). If the user has not specified one, ask once whether they want to configure Gmail / Google Workspace or QQ Mail.
5. Read the matching provider state machine completely and follow it without skipping a handoff:
   - **Gmail / Google Workspace (`--provider gmail`)**: [the Gmail setup state machine](references/gmail-state-machine.md)
   - **QQ Mail (`--provider qq`)**: [the QQ first-run state machine](references/first-run-state-machine.md)
6. Before the first user pause, actively open the chosen provider state machine's first browser page (`https://www.amazon.com/hz/mycd/myx` for Gmail's Amazon-first flow, `https://myaccount.google.com/apppasswords` at the Gmail App Password stage, and `https://mail.qq.com/` for QQ Mail) in a controllable browser or the system browser. Do not replace this action with instructions asking the user to open the page.

## Completion Contract

Treat these results distinctly:

- `provider_accepted`: the mail provider accepted the test message; setup is not complete.
- `device_confirmed`: the user found the test book on Kindle.
- `kindle --json capability` with `data.ready: true`: the capability is deployed.

After the user replies `Received on Kindle` (or an unambiguous equivalent in the user's conversation language), run:

```console
kindle --json confirm <jobId>
kindle --json capability
```

Finish only when the second command returns `data.state: "ready"`.

## Boundaries

- Never ask for any mailbox password, QQ authorization code, Gmail App Password, OTP, passkey, CAPTCHA, or QR content in chat.
- Ask the user to paste the authorization code or 16-letter App Password only into the single hidden terminal prompt.
- On macOS, create that hidden prompt with the CLI `--open-terminal` option (`kindle setup --open-terminal --provider <qq|gmail> ...`). Confirm that Terminal.app became visible before asking the user to paste anything.
- If the visible terminal does not open, stop the workflow and report the failure. Never fall back to asking the user to send, dictate, display, or paste the authorization code or App Password in chat.
- Ask for permission immediately before any test delivery or Amazon approved-sender change.
- When browser control is unavailable, show the provider's manual path diagram ([the QQ settings path diagram](assets/qq-manual-guide.svg) or [the Gmail manual path diagram](assets/gmail-manual-guide.svg)) and guide one click at a time.
- Keep the QQ authorization-code page or Gmail App Password dialog open until after pasting. Open Amazon in a separate browser tab or window so that page is not replaced.
- On Amazon.com, use the visible English labels `Preferences`, `Personal Document Settings`, `Send-to-Kindle E-Mail Settings`, and `Approved Personal Document E-mail List`; do not substitute translated labels for click targets.
- Communicate in the user's conversation language while keeping visible browser click targets verbatim (for example, English labels on Amazon.com and exact QQ Mail UI labels on `mail.qq.com`). End every pause with one concrete user action and a clear resume reply phrase.
