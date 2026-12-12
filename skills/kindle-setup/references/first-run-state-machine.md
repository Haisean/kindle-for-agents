# QQ Mail First-Run State Machine

Execute these stages in order. Preserve completed state across user replies. Adapt handoff wording and reply phrases to the user's conversation language while keeping browser click targets verbatim.

Do not launch the CLI before `QQ_CODE`, `AMAZON_CHECK`, and `TEST_APPROVAL` are all complete. The authorization code is copied once and pasted once.

| Stage | Agent action | User-only action | Required reply |
|---|---|---|---|
| `QQ_OPEN` | Actively open `https://mail.qq.com/` in a browser with the user's existing session before the first pause. Do not ask the user to open the URL before attempting it yourself. | Sign in if required. | `QQ signed in` |
| `QQ_SETTINGS` | In QQ Mail, locate Settings (`"设置"`) in the upper-right corner, then Account & Security (`"账号与安全"`) near the lower-left of the settings sidebar. | Click each named target one step at a time when browser control is unavailable. | `QQ settings opened` -> `Account & Security opened` |
| `QQ_SECURITY` | On the separate Account & Security page, select Security Settings (`"安全设置"`), then locate `POP3/IMAP/SMTP/Exchange/CardDAV` service (`"POP3/IMAP/SMTP/Exchange/CardDAV 服务"`). | Locate the service when browser control is unavailable, and complete identity verification if prompted. | `Mail service found` / `QQ verification complete` |
| `QQ_CODE` | Stop at Generate Authorization Code (`"生成授权码"`). Do not read the code or clipboard. In the same handoff message, state explicitly that the QQ page must remain open after copying. | Generate the code and click copy. Keep it in the clipboard, do not paste it yet, and keep the QQ page open. | `Auth code copied` |
| `AMAZON_OPEN` | Preserve the QQ page and open `https://www.amazon.com/hz/mycd/myx` in a new browser tab or window. Never substitute an `amazon.cn` URL or an old deep link. | Sign in to Amazon.com if required. | `Amazon signed in` |
| `AMAZON_PREFERENCES` | On `Manage Your Content and Devices`, click the `Preferences` tab on the right, then expand `Personal Document Settings`. Do not substitute translated click labels. | Click the named targets only when browser control is unavailable. | `Personal Document Settings expanded` |
| `AMAZON_CHECK` | Read the `@kindle.com` address and check `Approved Personal Document E-mail List`. | None when already approved. | No pause |
| `AMAZON_APPROVE` | State the exact sender address to be added and request confirmation before submitting. | Confirm the change or complete Amazon verification. | `Approve adding sender` / `Sender added` |
| `TEST_APPROVAL` | State that the next terminal paste will immediately submit one test EPUB from QQ Mail to Kindle. | Approve the test delivery in chat. | `Approve test send` |
| `CLI_SECRET` | On macOS, run `kindle setup --open-terminal --provider qq --agent-assisted --test-send-confirmed --smtp-user "<QQ address>" --kindle-email "<Kindle address>"` and verify that Terminal.app becomes visible. On Windows, run the same command without `--open-terminal` in an interactive local terminal. | Paste the copied code into the single hidden prompt and press Enter. If no visible terminal opens, do not expose the code; reply `Terminal not open`. | `Auth code pasted` / `Terminal not open` |
| `PROVIDER_CHECK` | Run `kindle --json jobs` and `kindle --json doctor`. Confirm `provider_accepted`. | None. | No pause |
| `DEVICE_CHECK` | Ask the user to sync Kindle and look for `Kindle for Agents Connection Test`. | Check the physical Kindle or Kindle app. | `Received on Kindle` / `Not received on Kindle` |
| `COMPLETE` | Run `kindle --json confirm <jobId>`, then `kindle --json capability`; verify `device_confirmed` and `data.ready: true`. | None. | No pause |

## Browser Rules

Prefer a browser surface that reuses the user's existing logged-in session. Follow that browser's own control skill and confirmation rules.

Do not assume a specific browser implementation:

1. Check whether the current agent can control an existing user browser session.
2. If yes, navigate and inspect visible settings directly.
3. If no, invoke the OS URL opener (`open` on macOS, `Start-Process` on Windows) before pausing, then show [the QQ manual path diagram](../assets/qq-manual-guide.svg).
4. Guide one visible click target at a time.
5. Never ask the user to scroll for the mail protocol service before they have entered Account & Security (`"账号与安全"`) -> Security Settings (`"安全设置"`).
6. Do not instruct the user to open QQ Mail manually unless an automated open attempt failed and that failure is reported explicitly.
7. After the authorization code is copied, keep the QQ page open and open Amazon in a new tab or window.

Authentication boundaries:

- Ask the user to sign in directly; never request credentials in chat.
- Leave OTP, CAPTCHA, QR scan, and security verification to the user.
- After login, require the exact resume reply before continuing navigation.
- Never transmit the QQ authorization code through agent chat, even if terminal automation fails.
- A missing terminal is a hard stop, not permission to request the code through another channel.

## QQ Mail Details

Required navigation path (verbatim QQ Mail Chinese UI labels in parentheses):

`QQ Mail top-right Settings ("设置") -> lower-left Account & Security ("账号与安全") -> new page Security Settings ("安全设置") -> POP3/IMAP/SMTP/Exchange/CardDAV Service ("POP3/IMAP/SMTP/Exchange/CardDAV 服务")`

Account & Security (`"账号与安全"`) opens a separate page with distinct Account Settings (`"账号设置"`) and Security Settings (`"安全设置"`) sections. The SMTP protocol toggle is under Security Settings, not general Account Settings.

The service section must indicate enabled status. If it is disabled, explain the account change and obtain confirmation before enabling it.

The authorization code is 16 alphanumeric characters with no fixed prefix or suffix. Do not inspect it. After copying, state:

```text
The authorization code is in your clipboard. Keep it out of chat, do not paste it yet, and keep the QQ Mail tab open.
Amazon will open in a separate tab or window. After verifying the Kindle address and approved sender list, a single hidden local terminal prompt will appear for pasting.
```

## Amazon Details

Always start from:

`https://www.amazon.com/hz/mycd/myx`

Do not infer the Amazon region from the user's language or location, and do not use discontinued `amazon.cn` URLs, `/mycd` shortcuts, or legacy `#/home/settings/payment` deep links.

Use the exact visible English Amazon.com labels:

`Manage Your Content and Devices -> Preferences (right tab) -> expand Personal Document Settings`

Read:

- `Send-to-Kindle E-Mail Settings` for the receiving `@kindle.com` address.
- `Approved Personal Document E-mail List` for the QQ sender address.

Skip the approval addition if the sender is already listed. If missing, request confirmation immediately before adding it.

## Agent and Terminal Ownership

Keep the agent as workflow controller. Use the terminal only for:

1. Hidden authorization-code input.
2. EPUB build and SMTP submission progress.
3. Machine-readable output.

Avoid duplicating prompts between chat and terminal. In agent-assisted mode:

- Obtain test-send approval in chat before launching the terminal.
- Pass `--test-send-confirmed`.
- Pass the verified `--smtp-user` and `--kindle-email` flags so the terminal prompts only once for the secret.
- Do not ask for a second `yes` confirmation after pasting the code.
- Do not report setup complete until `kindle --json capability` returns `data.ready: true`.

## Handoff Messages

QQ settings:

```text
Currently on the QQ Mail home page.
Next action: click Settings ("设置") in the upper-right corner.
Reply when done: QQ settings opened
```

Account and security:

```text
Currently on the QQ Mail settings page.
Next action: click Account & Security ("账号与安全") near the lower-left sidebar to open the security page.
Reply when done: Account & Security opened
```

Security settings:

```text
Currently on the Account & Security page. Mail protocol controls are under Security Settings rather than general account settings.
Next action: select Security Settings ("安全设置"), then locate POP3/IMAP/SMTP/Exchange/CardDAV Service ("POP3/IMAP/SMTP/Exchange/CardDAV 服务").
Reply when found: Mail service found (or if security verification appeared, reply after completing it: QQ verification complete)
```

Authorization code:

```text
Currently at Generate Authorization Code ("生成授权码"). The code must not be entered in chat.
Next action: complete verification, generate the 16-character authorization code, and copy it. Do not paste it yet and do not close the QQ Mail page.
Reply when copied: Auth code copied
```

After the user replies `Auth code copied`:

```text
Keep the authorization code in your clipboard without sending it in chat, and leave the QQ Mail page open.
Opening Amazon.com in a separate tab or window next.
```

Amazon settings:

```text
Currently on Amazon.com Manage Your Content and Devices.
Next action: click the Preferences tab on the right, then expand Personal Document Settings.
Reply when done: Personal Document Settings expanded
```

Test approval:

```text
QQ Mail and Amazon settings are verified. Pasting the authorization code in the next step will immediately send one test EPUB without an extra confirmation prompt.
Next action: confirm whether to proceed with sending the test book.
Reply to approve: Approve test send
```

Hidden paste (macOS):

```text
The macOS Terminal secure prompt is open. This is the only place to paste the authorization code.
Next action: press Command+V and press Enter at the prompt (input is hidden).
If no Terminal window appeared, do not paste the code in chat; reply: Terminal not open
After pasting, reply: Auth code pasted
```

Hidden paste (Windows):

```text
The local interactive terminal secure prompt is open. This is the only place to paste the authorization code.
Next action: press Ctrl+V (or right-click paste) and press Enter at the prompt (input is hidden).
If no terminal window appeared, do not paste the code in chat; reply: Terminal not open
After pasting, reply: Auth code pasted
```

Device confirmation:

```text
The mail server accepted the test EPUB (provider_accepted), which does not confirm Kindle device receipt.
Next action: open your Kindle device or Kindle app, sync, and check for "Kindle for Agents Connection Test".
Reply: Received on Kindle (or Not received on Kindle)
```
