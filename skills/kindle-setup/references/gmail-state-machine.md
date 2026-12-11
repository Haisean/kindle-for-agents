# Gmail setup state machine

Use these stages in order. Preserve completed stages across user replies and take each conditional branch only when it applies.

**Zero-clipboard-rot order:** finish Amazon verification, SMTP port pre-check, and opening the local hidden terminal **before** asking the user to click `创建` (`Create`) on Google App passwords. That way the user copies the 16 letters and immediately pastes them into the already-open terminal within seconds, with no back-and-forth with chat and no risk of the clipboard being overwritten.

| Stage | Agent action | User-only action | Required reply |
|---|---|---|---|
| `GMAIL_ACCOUNT` | Confirm which Gmail or Google Workspace address the user wants to bind (reuse the account/browser profile already selected by the user; if multiple browser profiles exist, remember and stay in the same profile). | Confirm the sender Gmail address only if ambiguous. | No pause when known |
| `AMAZON_OPEN` | Actively open [Amazon.com Manage Your Content and Devices](https://www.amazon.com/hz/mycd/myx) in a controllable browser or the system browser before the first pause. Dismiss regional interstitial banners (such as `Stay on Amazon.com`) if they block clicks. | Sign in on Amazon.com if prompted. | `Amazon已登录` |
| `AMAZON_PREFERENCES` | Click the visible English `Preferences` tab, then expand `Personal Document Settings`. | Click the named targets only when browser control is unavailable. | `已展开Personal Document Settings` |
| `AMAZON_CHECK` | Read the Kindle address under `Send-to-Kindle E-Mail Settings`, and check whether the chosen Gmail sender is already in `Approved Personal Document E-mail List`. | None when already approved. | No pause |
| `APPROVAL_GATE` | Combine any required permissions into **one** concise confirmation: (1) adding the Gmail sender to Amazon's `Approved Personal Document E-mail List` if missing, and (2) sending one test EPUB once the user pastes the App Password. After approval, submit the Amazon sender addition (if needed) and verify it appears in the list. | Approve adding the sender (if missing) and sending the test book. Handle any Amazon verification if prompted. | `允许添加并发送测试书` / `允许发送测试书` |
| `SMTP_PRECHECK` | Before asking the user to generate an App Password, verify basic TLS reachability to `smtp.gmail.com:465` (e.g. a quick non-authenticated TLS handshake check). Many proxy/airport nodes block outbound SMTP ports 465/587 even when HTTPS 443 works; if blocked, report it immediately so the user can switch to an SMTP-capable node first instead of wasting an App Password flow. | Switch proxy node or allow direct access to `smtp.gmail.com` if SMTP 465/587 is blocked. | `已切换节点` (only if blocked) |
| `CLI_TERMINAL` | Open the local hidden terminal prompt **before** handing off Google App Password creation. On macOS, run `kindle setup --open-terminal --provider gmail --agent-assisted --test-send-confirmed --smtp-user "<Gmail address>" --kindle-email "<Kindle address>"` and confirm Terminal.app became visible. On Windows, open the same command without `--open-terminal` in a visible interactive local terminal. If no visible terminal opens, hard-stop immediately. | None yet — leave the terminal open and ready. | No pause (hard stop if terminal fails to open) |
| `GMAIL_OPEN` | Open [App passwords](https://myaccount.google.com/apppasswords) directly in the browser profile for the chosen Gmail address. If Google redirects to sign-in or passkey/2FA verification, stop and hand off (`GMAIL_VERIFY`). If the App passwords form is immediately visible, auto-fill `Kindle for Agents` into `应用名称` (`App name`), stop **before** `创建` (`Create`), and proceed to `GMAIL_CODE_AND_PASTE`. | Sign in or complete passkey / 2-Step Verification if Google prompts (`GMAIL_VERIFY`). | `Google验证已完成` (only if prompted) |
| `GMAIL_SECURITY` | Only if App passwords is unavailable after verification: open [Security & sign-in](https://myaccount.google.com/security), locate `安全性与登录` (`Security & sign-in`) → `您的 Google 账号登录选项` (`How you sign in to Google`) → `两步验证` (`2-Step Verification`). If off, pause before the account change; once enabled, return directly to `https://myaccount.google.com/apppasswords`. If already on and App passwords remains unavailable, explain account eligibility limits below. | Enable `开启两步验证` (`Turn on 2-Step Verification`) if desired. | `两步验证已开启` / `暂不开启两步验证` |
| `GMAIL_CODE_AND_PASTE` | If `应用名称` (`App name`) is not yet filled, auto-fill `Kindle for Agents` now and stop **before** clicking `创建` (`Create`). **Never snapshot, screenshot, or read the Google tab again after handing off.** Tell the user to complete one continuous 15-second burst: click `创建` (`Create`) → manually select the 16 letters and copy (`⌘+C` / `Ctrl+C`, since Google's dialog has no Copy button) → immediately paste into the already-open local terminal and press `Enter` → click `完成` (`Done`) once delivery starts. | Click `创建` (`Create`), select and copy the 16 letters, immediately paste into the already-open hidden terminal prompt, press `Enter`, then click `完成` (`Done`). | `应用专用密码已粘贴` / `终端未打开` |
| `PROVIDER_CHECK` | Inspect the setup test job via `kindle --json jobs` / `kindle --json capability` and `kindle --json doctor`. Confirm `provider_accepted` and SMTP verification passing. Investigate any delivery failure before proceeding. | None. | No pause |
| `DEVICE_CHECK` | Ask the user to sync their Kindle or Kindle App and look for `《Kindle for Agents 首次连接测试书》`. | Check the physical Kindle or Kindle App. | `Kindle已收到` / `Kindle未收到` |
| `COMPLETE` | After `Kindle已收到`, run `kindle --json confirm <jobId>`, then `kindle --json capability`. Verify `device_confirmed` and `data.ready: true`. | None. | No pause |

## Verified live Google UI notes

Observed in real Simplified Chinese sessions on macOS:

1. **Security page (`https://myaccount.google.com/security`)**: opens directly for signed-in accounts and shows `安全性与登录` (`Security & sign-in`) → `您的 Google 账号登录选项` (`How you sign in to Google`) → `两步验证` (`2-Step Verification`, linking to `https://myaccount.google.com/signinoptions/twosv`).
2. **Direct App passwords URL (`https://myaccount.google.com/apppasswords`)**: redirects to passkey/re-auth challenge (`https://accounts.google.com/v3/signin/challenge/pk`) with heading `请使用您的通行密钥证实是您本人在登录`, buttons `继续` (`Continue`) and `试试其他方式` (`Try another way`), and auto-returns to `https://myaccount.google.com/apppasswords?rapt=...` after verification.
3. **App passwords form (`应用专用密码`)**:
   - Existing passwords list under `您的应用专用密码` with revoke icon button `撤消应用专用密码`.
   - Creation form prompt `若要设置新的应用专用密码，请在下方输入密码名称…`, input label `应用名称` (`App name`), submit button `创建` (`Create`).
   - **Auto-fill rule**: when browser control is available, the Agent should auto-fill `Kindle for Agents` into `应用名称` (`App name`) before handing off so the user does not have to type it.
4. **Generated password dialog (`dialog "生成的应用专用密码"`)**:
   - Displays the 16 letters in 4 groups separated by spaces (the CLI automatically strips spaces/hyphens on paste).
   - **There is NO "Copy" button** — only a `完成` (`Done`) button. The user must highlight the 16 letters and press `Command+C` (`⌘+C`) or `Ctrl+C`, and must **not** click `完成` (`Done`) until after pasting into the terminal (Google will not display the password again).
   - **Critical privacy note**: Google renders the 16 characters as text nodes inside the accessibility tree of `dialog "生成的应用专用密码"`. Therefore, the Agent **must stop before `创建` (`Create`)** and **must never run `snapshot`, screenshot, or DOM inspection on that Google tab** while the dialog may be open. If a dialog is ever accidentally opened before handoff, instruct the user to revoke that entry (`撤消应用专用密码`) and generate a fresh one after handoff.
5. **Account eligibility**: if 2-Step Verification is already on and App passwords is still unavailable, Google may restrict App passwords for Workspace accounts (admin policy), accounts using security keys as the only second step, or accounts enrolled in Advanced Protection. [Google App Passwords help](https://support.google.com/accounts/answer/185833?hl=en)

## Browser and secret boundaries

- Without browser control, actively invoke the OS URL opener (`open` on macOS, `Start-Process` on Windows) and show the [Gmail manual path diagram](../assets/gmail-manual-guide.svg).
- Google sign-in, passkeys, passwords, one-time codes, two-step prompts, and CAPTCHAs are user-only. Keep their contents out of chat, screenshots, tool logs, and commands.
- Never inspect the Google App passwords tab after handing off at `创建` (`Create`), never read the clipboard, and never ask for the App Password in chat.
- A missing hidden terminal prompt is a hard stop. Never fall back to asking for the App Password in chat.

## Amazon and local terminal

Use `https://www.amazon.com/hz/mycd/myx` for Amazon.com. Keep the English labels `Preferences`, `Personal Document Settings`, `Send-to-Kindle E-Mail Settings`, and `Approved Personal Document E-mail List` as click targets. If Amazon shows a regional modal (e.g. `Visiting from Canada?` / `Stay on Amazon.com`), dismiss it with `Stay on Amazon.com` before clicking `Add Address`.

On macOS, open the visible terminal right after Amazon approval and SMTP pre-check:

```sh
kindle setup --open-terminal --provider gmail --agent-assisted --test-send-confirmed --smtp-user "<Gmail address>" --kindle-email "<Kindle address>"
```

On Windows, run it in a visible local terminal without `--open-terminal`. Pass both verified addresses so the terminal asks only for the single hidden App Password and sends immediately after paste.

## Handoff messages

Combined Amazon + test approval (when sender is not yet approved):

```text
已核对 Amazon.com 的 Personal Document Settings：
- Kindle 接收邮箱：<masked Kindle address>
- 认可发件人列表尚未包含 <masked Gmail address>

请一次确认以下两步：
1. 允许把 <masked Gmail address> 添加到 Amazon 认可发件人列表；
2. 添加并打开本地隐藏终端后，允许在你粘贴应用专用密码时立即发送一本测试 EPUB。
允许请回复：允许添加并发送测试书
```

SMTP port blocked by proxy:

```text
检测到当前网络或代理节点拦截了 smtp.gmail.com 的 465/587 端口（TLS 握手被远端断开），继续创建应用密码也会发送失败。
请先切换一个允许 SMTP 出站的代理节点（或放行 smtp.gmail.com 直连），切好后回复：已切换节点
```

Google verification (when prompted):

```text
本地隐藏终端已经打开就绪。现在 Google 页面要求验证是您本人在登录。
请点击页面上的「继续」（或「试试其他方式」）完成身份验证；密码、验证码和通行密钥都留在 Google 页面。
验证进入「应用专用密码」页后请回来回复：Google验证已完成（由我代填应用名称）。如果您想手动直接完成，请先在「应用名称」填入 Kindle for Agents，再点「创建」→ 选中 16 个字母复制 → 立刻粘进已打开的终端按 Enter。
```

One-burst Create + Copy + Paste (when form is visible and Agent has filled `Kindle for Agents`):

```text
本地隐藏终端已经打开就绪，我也已经在 Google 页面帮你把「应用名称」填成了 Kindle for Agents（之后我不会再读取该标签页）。
现在一口气完成最后一步：
1. 点击 Google 页面上的「创建」（Create）；
2. 弹窗没有复制按钮——请用鼠标选中 16 个字母按 Command+C / Ctrl+C（先不要点「完成」）；
3. 立刻切到已经打开的本地终端窗口按 Command+V / Ctrl+V，再按 Enter（输入不会显示，带空格也没关系）；
4. 看到测试书发送成功后再回 Google 弹窗点「完成」（如果提示密码错误或粘贴有误，可保持弹窗不关，重新选中复制后再试）。

完成后回来回复：应用专用密码已粘贴（如果未看到终端窗口，请勿发密码到聊天，回复：终端未打开）
```

Device confirmation:

```text
Gmail 服务器已接收测试 EPUB（provider_accepted），但还不能代表 Kindle 已收到。
请同步 Kindle 设备或 Kindle App，查找《Kindle for Agents 首次连接测试书》。
看到后回复：Kindle已收到；没有看到则回复：Kindle未收到
```
