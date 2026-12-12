# Kindle for Agents

English | [简体中文](README.zh-CN.md)

> Local-first Kindle delivery primitive (CLI + Agent Skills) for personal AI agents.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-LTS%20(22%2F24)-339933.svg)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-lightgrey.svg)](#requirements-and-scope)

Kindle for Agents converts local documents (Markdown, TXT, HTML, EPUB) into validated reflowable EPUB files and delivers them to a Kindle device or Kindle app through Amazon Send-to-Kindle email. It is designed as a deterministic local tool for AI agents rather than an e-book library manager.

---

## Design Principles and Scope

1. **Deterministic agent interface**: Every command supports pure, parseable `--json` output (accepted before or after subcommands, with human logs suppressed on `stdout`). The CLI exposes a `capability` readiness check and enforces a strict boundary between `provider_accepted` (accepted by the mail server) and `device_confirmed` (verified on the target Kindle). Credentials are never requested through chat or written in plaintext.
2. **One-time setup, shared local state**: SMTP authorization and Amazon approved-sender verification are completed once per OS user. Credentials are stored in the platform secret store (Windows DPAPI or macOS login Keychain) with no relay server required. Built-in skill sync (`kindle skills install`) distributes the bundled skills to `~/.agents/skills/` and detected host directories (`~/.claude/skills/`, `~/.gemini/config/skills/`).
3. **Narrow delivery scope**: The runtime contains only document parsing and conversion (including GFM tables, code blocks, and local relative image embedding), EPUB structure validation, and SMTP delivery. It does not manage local book libraries, perform complex print layout, or replace Calibre.

> **When to use Calibre instead**: For graphical library management, batch metadata editing, or advanced format layout conversion, use Calibre (or its CLI). Kindle for Agents targets automated local document delivery from AI agent sessions.

---

## Requirements and Scope

- **Input formats**: `.md`, `.txt`, `.html`, `.epub` (outputs validated reflowable EPUB; Markdown and HTML support GFM tables, fenced code blocks, and automatic local relative image embedding)
- **Operating systems**: Windows 10/11 and macOS with Node.js LTS (22 or 24)
- **Sender mail providers**:
  - **Gmail / Google Workspace** (`--provider gmail`): guided setup using a 16-letter Google App Password (`smtp.gmail.com:465`; requires 2-Step Verification)
  - **QQ Mail** (`--provider qq`): guided setup using a 16-character SMTP authorization code (`smtp.qq.com:465`)
  - **Custom SMTP**: manual setup via `kindle setup` for other standard SMTP providers such as 163 Mail (personal Outlook / Hotmail accounts are excluded because Microsoft disabled basic SMTP password authentication)
- **Kindle account**: active international Amazon Send-to-Kindle sites (defaults to `amazon.com`, configurable via [Manage Your Content and Devices](https://www.amazon.com/hz/mycd/myx); supports `--region` for `amazon.co.jp`, `amazon.co.uk`, `amazon.de`, `amazon.fr`, `amazon.it`, `amazon.es`, `amazon.ca`, `amazon.com.au`, and `amazon.in`; discontinued `amazon.cn` is not supported)

---

## Quick Start

### Option 1: Agent-led setup (recommended)

Provide the following instruction to your AI agent:

> Clone `https://github.com/haisean996/kindle-for-agents`, read the README, and deploy the local Kindle delivery capability. Setup is complete only when `kindle --json capability` returns `ready: true`.

<details>
<summary>Agent execution contract</summary>

1. Identify the host OS and run the matching bootstrap script: `scripts/bootstrap.ps1` on Windows, `scripts/bootstrap.sh` on macOS.
2. The bootstrap script installs the global `kindle` command and syncs the four bundled skills to `~/.agents/skills/` (plus `~/.claude/skills/` and `~/.gemini/config/skills/` when present).
3. Run `kindle --json capability`. If `data.ready` is `false`, follow [`skills/kindle-setup/SKILL.md`](skills/kindle-setup/SKILL.md) to select a sender provider (Gmail / Google Workspace or QQ Mail), verify Amazon approved-sender settings, send a test EPUB, and confirm arrival on the device.
4. `provider_accepted` indicates only mail-server acceptance. Wait for the user to confirm the test book on Kindle, then run `kindle --json confirm <jobId>` and verify that `kindle --json capability` returns `data.state: "ready"` and `data.ready: true`.

</details>

### Option 2: Manual installation

Clone the repository and run the bootstrap script for your platform:

```powershell
# Windows
powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap.ps1
```

```bash
# macOS
bash ./scripts/bootstrap.sh
```

The script installs the global `kindle` command for the current user and syncs the four bundled skills into `~/.agents/skills/` (as well as `~/.claude/skills/` and `~/.gemini/config/skills/` if detected). Run `kindle setup` for custom SMTP, or specify a guided provider (`kindle setup --provider gmail` or `kindle setup --provider qq`). After the test book appears on your Kindle device or Kindle app, run:

```bash
kindle --json confirm <jobId>
kindle --json capability
```

### Routine Delivery

Once configured, invoke `$send-to-kindle` through an agent or run the CLI directly:

```bash
# Convert and validate without sending
kindle --json send "<absolute-file-path>" --dry-run

# Convert, validate, and deliver to Kindle
kindle --json send "<absolute-file-path>"
```

> `provider_accepted` indicates the SMTP server accepted the message. Actual appearance on the device depends on Amazon Send-to-Kindle processing latency.

---

## CLI Commands

| Command | Description |
| --- | --- |
| `kindle capability` | Check whether the local Kindle delivery capability is `ready` |
| `kindle setup` | Run initial setup, reauthorization, and connectivity test delivery |
| `kindle send <file>` | Convert, validate, and send a local document to Kindle |
| `kindle jobs [jobId]` | Inspect recent delivery jobs or a specific job ID |
| `kindle confirm [jobId]` | Record device-side receipt for an accepted job |
| `kindle doctor` | Diagnose platform support, local state, credentials, and SMTP reachability |
| `kindle skills [install]` | Sync bundled skills to detected AI host directories (supports `--target`) |
| `kindle reset` | Remove local configuration, stored credentials, and job history |

All internal state is managed by the `kindle` CLI; neither users nor agents need to edit configuration files manually. Global options `--json` and `--debug` are accepted either before or after subcommands (for example, `kindle --json capability` and `kindle capability --json` are equivalent).

---

## Bundled Skills

Bundled Agent Skills live under [`skills/`](skills):

- [`kindle-for-agents`](skills/kindle-for-agents/SKILL.md): primary router that inspects `capability` and dispatches to setup or routine delivery
- [`kindle-setup`](skills/kindle-setup/SKILL.md): first-run configuration, reauthorization, and repair
- [`send-to-kindle`](skills/send-to-kindle/SKILL.md): routine local document conversion and delivery

<details>
<summary>Legacy compatibility (kindle-bridge)</summary>

The project was previously named `kindle-bridge`. To preserve existing installations:

- A legacy router skill [`kindle-bridge`](skills/kindle-bridge/SKILL.md) and command aliases (`connect` -> `setup`, `status` -> `jobs`) remain available.
- Local storage directories keep the `kindle-bridge` directory key so upgrades retain existing configuration and job history. The macOS Keychain service name is `com.kindle-for-agents.smtp-credentials`.

</details>

---

## Security and Privacy

- **Credential storage**: Windows uses current-user DPAPI; macOS uses the login Keychain (macOS may prompt for Keychain access on first read/write).
- **Local storage paths**:
  - Configuration: Windows `%APPDATA%\kindle-bridge` | macOS `~/Library/Application Support/kindle-bridge`
  - Cache and jobs: Windows `%LOCALAPPDATA%\kindle-bridge` | macOS `~/Library/Caches/kindle-bridge`
  - Temporary conversion files: isolated under `%LOCALAPPDATA%\kindle-bridge\temp` (Windows) or `~/Library/Caches/kindle-bridge/temp` (macOS) rather than the caller's working directory
- **Authentication boundary**: Amazon sign-in, OTPs, CAPTCHAs, QQ security checks, and Google passkeys / 2-Step Verification are performed directly by the user on official provider pages. No project-hosted server handles credentials or documents.

---

## Uninstallation

To remove the tool completely:

1. Run `kindle reset` to delete local configuration, stored credentials, and job history.
2. Run `npm uninstall -g kindle-for-agents` to remove the global `kindle` binary.
3. Remove the four skill directories (`kindle-for-agents`, `kindle-setup`, `send-to-kindle`, `kindle-bridge`) from `~/.agents/skills/`, and from `~/.claude/skills/` or `~/.gemini/config/skills/` if synced there.

---

## Local Development

```bash
npm ci
npm run build
npm test
```

GitHub Actions runs installation, build, unit tests, and `npm pack --dry-run` on both **Windows and macOS** (`windows-latest` and `macos-latest`) across Node.js 22 and 24 on pull requests and `main` updates.

---

## Issue Reporting and License

- Report installation, setup, conversion, or delivery defects using the [Bug Report template](https://github.com/haisean996/kindle-for-agents/issues/new?template=bug_report.yml). Use [Issues](https://github.com/haisean996/kindle-for-agents/issues) for other feedback.
- Before opening an issue, you may run `kindle --json doctor` for diagnostics. **Remove email addresses, OS usernames, local paths, and job IDs before posting, and never submit passwords, authorization codes, App Passwords, OTPs, or QR contents.**

Licensed under the [MIT License](LICENSE).

> Disclaimer: Kindle for Agents is an unofficial open-source project and is not affiliated with, sponsored by, or endorsed by Amazon. Kindle is a trademark of Amazon.com, Inc. or its affiliates.
