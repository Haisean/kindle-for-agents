---
name: send-to-kindle
description: Convert and send a local Markdown, HTML, text, or EPUB document through an already configured Kindle for Agents capability. Use when the user asks an Agent to send, push, deliver, or test a local article or book on Kindle after setup.
---

# Send to Kindle

Keep routine delivery direct. Do not load or repeat first-run setup when the capability is ready.

## Workflow

1. Run `kindle --json capability`.
2. If `data.ready` is `false`, state the returned reason and route to `$kindle-setup`. Do not reconstruct setup inside this skill.
3. Resolve the exact local input file. If the path is ambiguous, ask only which file to send.
4. Run:

   ```console
   kindle --json send "<absolute-file-path>"
   ```

   (`kindle send` parses, converts, and validates the EPUB before submitting. Pass `--dry-run` only when the user explicitly asks to convert or validate without sending.)

5. Report the returned state accurately:

   - `provider_accepted`: submitted to the mail provider; delivery to Kindle is in progress.
   - `failed`: report the error and the single next action.

Never claim the device has already received a document solely from `provider_accepted`, and do not ask the user to confirm receipt after a routine send.

## Boundaries

- Never expose or request stored credentials.
- Never rerun setup when `data.ready` is `true`.
