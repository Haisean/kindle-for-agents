# Gmail Setup State Machine

Execute these stages in order. Preserve completed stages across user replies and take each conditional branch only when applicable. Adapt handoff wording and reply phrases to the user's conversation language while keeping browser click targets verbatim.

**Zero-clipboard-rot sequence:** complete Amazon verification, SMTP port pre-check, and opening the local hidden terminal **before** asking the user to click `Create` on Google App passwords. The user can then copy the 16 letters and paste them into the already-open terminal immediately with no intermediate chat turn and no clipboard overwrite risk.

| Stage | Agent action | User-only action | Required reply |
|---|---|---|---|
| `GMAIL_ACCOUNT` | Confirm which Gmail or Google Workspace address to bind (reuse the active account/browser profile when already known; stay in the same profile if multiple profiles exist). | Confirm the sender Gmail address only if ambiguous. | No pause when known |
| `AMAZON_OPEN` | Actively open [Amazon.com Manage Your Content and Devices](https://www.amazon.com/hz/mycd/myx) in a controllable browser or the system browser before the first pause. Dismiss regional banners (such as `Stay on Amazon.com`) if they block clicks. | Sign in on Amazon.com if prompted. | `Amazon signed in` |
| `AMAZON_PREFERENCES` | Click the visible `Preferences` tab, then expand `Personal Document Settings`. | Click the named targets only when browser control is unavailable. | `Personal Document Settings expanded` |
| `AMAZON_CHECK` | Read the Kindle address under `Send-to-Kindle E-Mail Settings` and check whether the chosen Gmail sender is already in `Approved Personal Document E-mail List`. | None when already approved. | No pause |
| `APPROVAL_GATE` | Combine any required permissions into **one** confirmation: (1) adding the Gmail sender to Amazon's `Approved Personal Document E-mail List` if missing, and (2) sending one test EPUB once the user pastes the App Password. After approval, submit the Amazon sender addition (if needed) and verify it appears in the list. | Approve adding the sender (if missing) and sending the test book. Handle any Amazon verification if prompted. | `Approve adding sender and test send` / `Approve test send` |
| `SMTP_PRECHECK` | Before asking the user to generate an App Password, verify basic TLS reachability to `smtp.gmail.com:465` (a non-authenticated TLS handshake check). Many proxy nodes block outbound SMTP ports 465/587 even when HTTPS 443 works; if blocked, report immediately so the user can switch nodes first. | Switch proxy node or allow direct access to `smtp.gmail.com` if SMTP 465/587 is blocked. | `Proxy switched` (only if blocked) |
| `CLI_TERMINAL` | Open the local hidden terminal prompt **before** handing off Google App Password creation. On macOS, run `kindle setup --open-terminal --provider gmail --agent-assisted --test-send-confirmed --smtp-user "<Gmail address>" --kindle-email "<Kindle address>"` and confirm Terminal.app became visible. On Windows, run the same command without `--open-terminal` in a visible interactive local terminal. Hard-stop if no visible terminal opens. | None yet; leave the terminal open and ready. | No pause (hard stop if terminal fails to open) |
| `GMAIL_OPEN` | Open [App passwords](https://myaccount.google.com/apppasswords) directly in the browser profile for the chosen Gmail address. If Google redirects to sign-in or passkey/2FA verification, stop and hand off (`GMAIL_VERIFY`). If the App passwords form is immediately visible, auto-fill `Kindle for Agents` into `App name`, stop **before** `Create`, and proceed to `GMAIL_CODE_AND_PASTE`. | Sign in or complete passkey / 2-Step Verification if Google prompts (`GMAIL_VERIFY`). | `Google verification complete` (only if prompted) |
| `GMAIL_SECURITY` | Only if App passwords is unavailable after verification: open [Security & sign-in](https://myaccount.google.com/security), locate `Security & sign-in` -> `How you sign in to Google` -> `2-Step Verification`. If off, pause before the account change; once enabled, return directly to `https://myaccount.google.com/apppasswords`. If already on and App passwords remains unavailable, explain the account eligibility limits below. | Enable `Turn on 2-Step Verification` if desired. | `2-Step Verification enabled` / `Skip 2-Step Verification` |
| `GMAIL_CODE_AND_PASTE` | If `App name` is not yet filled, auto-fill `Kindle for Agents` now and stop **before** clicking `Create`. **Never snapshot, screenshot, or inspect the Google tab again after handing off.** Instruct the user to complete one continuous sequence: click `Create` -> highlight and copy the 16 letters (`Command+C` / `Ctrl+C`, as Google's dialog has no Copy button) -> paste directly into the already-open local terminal and press `Enter` -> click `Done` after delivery succeeds. | Click `Create`, select and copy the 16 letters, paste into the open hidden terminal prompt, press `Enter`, then click `Done`. | `App Password pasted` / `Terminal not open` |
| `PROVIDER_CHECK` | Inspect the setup test job via `kindle --json jobs`, `kindle --json capability`, and `kindle --json doctor`. Confirm `provider_accepted` and SMTP verification passing. Investigate any failure before proceeding. | None. | No pause |
| `DEVICE_CHECK` | Ask the user to sync their Kindle or Kindle app and check for `Kindle for Agents Connection Test`. | Check the physical Kindle or Kindle app. | `Received on Kindle` / `Not received on Kindle` |
| `COMPLETE` | After `Received on Kindle`, run `kindle --json confirm <jobId>`, then `kindle --json capability`. Verify `device_confirmed` and `data.ready: true`. | None. | No pause |

## Verified Live Google UI Behavior

Observed in live browser sessions:

1. **Security page (`https://myaccount.google.com/security`)**: opens directly for signed-in accounts and shows `Security & sign-in` -> `How you sign in to Google` -> `2-Step Verification` (linking to `https://myaccount.google.com/signinoptions/twosv`).
2. **Direct App passwords URL (`https://myaccount.google.com/apppasswords`)**: redirects to a passkey or re-authentication challenge (`https://accounts.google.com/v3/signin/challenge/pk`) with `Continue` and `Try another way`, and automatically returns to `https://myaccount.google.com/apppasswords?rapt=...` after verification.
3. **App passwords form**:
   - Lists existing passwords with a revoke button.
   - Creation form exposes the `App name` input and `Create` submit button.
   - **Auto-fill rule**: when browser control is available, fill `Kindle for Agents` into `App name` before handing off.
4. **Generated password dialog**:
   - Displays 16 letters in 4 space-separated groups (the CLI automatically strips spaces and hyphens on paste).
   - **No Copy button exists** — only a `Done` button. The user must highlight the 16 letters and press `Command+C` or `Ctrl+C`, and must keep the dialog open until pasting succeeds (Google does not display the password again after closing).
   - **Secret-exposure boundary**: Google renders the 16 characters as text nodes inside the accessibility tree of the generated password dialog. The agent **must stop before `Create`** and **must never run `snapshot`, screenshot, or DOM inspection on that tab** while the dialog may be open. If a dialog is accidentally opened prior to handoff, instruct the user to revoke that entry and generate a new one after handoff.
5. **Account eligibility**: if 2-Step Verification is enabled and App passwords remains unavailable, Google may restrict App passwords for Google Workspace accounts (admin policy), security-key-only accounts, or accounts enrolled in Advanced Protection. See [Google App Passwords documentation](https://support.google.com/accounts/answer/185833?hl=en).

## Browser and Secret Boundaries

- Without browser control, invoke the OS URL opener (`open` on macOS, `Start-Process` on Windows) and display [the Gmail manual path diagram](../assets/gmail-manual-guide.svg).
- Google sign-in, passkeys, passwords, OTPs, 2-Step prompts, and CAPTCHAs are user-only. Keep their values out of chat, screenshots, tool logs, and command arguments.
- Never inspect the Google App passwords tab after handing off at `Create`, never read the clipboard, and never ask for the App Password in chat.
- A missing hidden terminal prompt is a hard stop. Never fall back to asking for the App Password in chat.

## Amazon and Local Terminal

Use `https://www.amazon.com/hz/mycd/myx` for Amazon.com. Keep the visible English labels `Preferences`, `Personal Document Settings`, `Send-to-Kindle E-Mail Settings`, and `Approved Personal Document E-mail List` as click targets. Dismiss regional modals (such as `Stay on Amazon.com`) before clicking `Add Address`.

On macOS, open the visible terminal immediately after Amazon approval and SMTP pre-check:

```sh
kindle setup --open-terminal --provider gmail --agent-assisted --test-send-confirmed --smtp-user "<Gmail address>" --kindle-email "<Kindle address>"
```

On Windows, run the same command without `--open-terminal` in a visible local terminal. Passing both verified addresses restricts the terminal to a single hidden App Password prompt and triggers immediate test delivery on Enter.

## Handoff Messages

Combined Amazon + test approval (when sender is not yet approved):

```text
Verified Amazon.com Personal Document Settings:
- Kindle receiving address: <masked Kindle address>
- Approved Personal Document E-mail List does not yet include <masked Gmail address>

Confirm both actions together:
1. Add <masked Gmail address> to the Amazon Approved Personal Document E-mail List.
2. After opening the local hidden terminal, submit one test EPUB immediately when you paste the App Password.
Reply to approve: Approve adding sender and test send
```

SMTP port blocked by proxy:

```text
TLS connection to smtp.gmail.com:465 failed (connection closed before TLS handshake completed). Generating an App Password now will fail during test submission.
Next action: switch to a proxy node that permits outbound SMTP ports 465/587, or allow direct connections to smtp.gmail.com.
Reply when ready: Proxy switched
```

Google verification (when prompted):

```text
The local hidden terminal is open and waiting. Google requires identity verification before opening App passwords.
Next action: click Continue (or Try another way) on the Google page and complete verification. Keep passwords, OTPs, and passkeys on the Google page.
Reply after reaching App passwords: Google verification complete
(Or to finish directly: enter "Kindle for Agents" in App name, click Create, highlight and copy the 16 letters, paste into the open terminal, and press Enter.)
```

One-step Create + Copy + Paste (when form is visible and `Kindle for Agents` is pre-filled):

```text
The local hidden terminal is open and "Kindle for Agents" is filled in App name. The Google tab will not be read again.
Complete the remaining steps in sequence:
1. Click Create on the Google App passwords page.
2. Highlight the 16 letters and copy them with Command+C / Ctrl+C (there is no Copy button; leave the dialog open for now).
3. Switch to the open local terminal window, paste with Command+V / Ctrl+V, and press Enter (input is hidden; spaces are stripped automatically).
4. Once test delivery succeeds, click Done on the Google dialog.

Reply when done: App Password pasted (if no terminal window is visible, do not paste the password in chat; reply: Terminal not open)
```

Device confirmation:

```text
Gmail accepted the test EPUB (provider_accepted), which does not confirm Kindle device receipt.
Next action: sync your Kindle device or Kindle app and check for "Kindle for Agents Connection Test".
Reply: Received on Kindle (or Not received on Kindle)
```
