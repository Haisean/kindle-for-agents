# Kindle for Agents

[English](README.md) | 简体中文

> 面向个人 AI Agent 的本地优先 Kindle 文档投递原语（CLI + Agent Skills）。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-LTS%20(22%2F24)-339933.svg)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-lightgrey.svg)](#适用范围与前置条件)

Kindle for Agents 将本地文档（Markdown、TXT、HTML、EPUB）转换为结构合规的可重排 EPUB，并通过 Amazon Send-to-Kindle 邮件通道投递至用户的 Kindle 设备或 Kindle App。该项目定位为供 AI Agent 稳定调用的本地投递工具，而非图形化电子书库管理软件。

---

## 设计原则与能力边界

1. **确定性的 Agent 调用接口**：所有命令均支持纯净可解析的 `--json` 输出（置于子命令前后均可，过程日志不污染 `stdout`）。CLI 提供 `capability` 就绪态检查，并严格区分 `provider_accepted`（邮件服务器已接收）与 `device_confirmed`（Kindle 设备端已确认）。凭据不经由聊天传输，也不以明文写入本地文件。
2. **一次配置、本机多 Agent 共用**：SMTP 授权与 Amazon 可信发件人核对在当前系统用户下仅需完成一次。凭据由系统安全存储隔离保存（Windows DPAPI / macOS 登录钥匙串），无需自建中转服务器。通过 `kindle skills install` 可将内置 Skills 同步至 `~/.agents/skills/` 以及检测到的宿主目录（`~/.claude/skills/`、`~/.gemini/config/skills/`）。
3. **收敛的单一职责**：运行时仅包含文档解析与转换（支持 GFM 表格、代码块与本地相对路径图片内嵌）、EPUB 结构校验与 SMTP 投递。不提供本地书库管理、复杂出版级精排，也不替代 Calibre。

> **何时应选择 Calibre**：如需图形化管理电子书库、批量编辑元数据或复杂排版格式转换，请使用 Calibre（或其 CLI）。Kindle for Agents 专注于 AI Agent 会话中的自动化本地文档投递。

---

## 适用范围与前置条件

- **输入格式**：`.md`、`.txt`、`.html`、`.epub`（输出经过校验的可重排 EPUB；Markdown 与 HTML 支持 GFM 表格、围栏代码块及本地相对路径图片自动内嵌）
- **操作系统**：Windows 10/11、macOS，需安装 Node.js LTS（22 或 24）
- **发件邮箱**：
  - **Gmail / Google Workspace**（`--provider gmail`）：向导式配置，使用 16 位 Google 应用专用密码（`smtp.gmail.com:465`，需开启 Google 两步验证）
  - **QQ 邮箱**（`--provider qq`）：向导式配置，使用 16 位 SMTP 授权码（`smtp.qq.com:465`）
  - **自定义 SMTP**：可通过 `kindle setup` 手动配置 163 等其他标准 SMTP 邮箱（个人 Outlook / Hotmail 已停用传统 SMTP 密码认证，不在支持范围内）
- **Kindle 账户**：支持仍在运营的国际 Amazon Send-to-Kindle 站点（默认 `amazon.com`，在 [Manage Your Content and Devices](https://www.amazon.com/hz/mycd/myx) 配置可信发件人；支持通过 `--region` 指定 `amazon.co.jp`、`amazon.co.uk`、`amazon.de`、`amazon.fr`、`amazon.it`、`amazon.es`、`amazon.ca`、`amazon.com.au`、`amazon.in`；不支持已停运的 `amazon.cn`）

---

## 快速开始

### 方式一：交由 AI Agent 完成部署（推荐）

将以下指令发送给你的 AI Agent：

> 请克隆 `https://github.com/haisean996/kindle-for-agents`，阅读 README，并帮我部署本机 Kindle 投递能力。部署完成以 `kindle --json capability` 返回 `ready: true` 为准。

<details>
<summary>Agent 执行约定</summary>

1. 识别当前操作系统并运行对应的安装脚本：Windows 执行 `scripts/bootstrap.ps1`，macOS 执行 `scripts/bootstrap.sh`。
2. 脚本会安装全局 `kindle` 命令，并将 4 个内置 Skills 同步至 `~/.agents/skills/`（如检测到 `~/.claude/skills/` 或 `~/.gemini/config/skills/` 也会自动同步）。
3. 运行 `kindle --json capability`。若 `data.ready` 为 `false`，按 [`skills/kindle-setup/SKILL.md`](skills/kindle-setup/SKILL.md) 选择发件商（Gmail / Google Workspace 或 QQ 邮箱），核对 Amazon 可信发件人、完成测试投递与设备端确认。
4. `provider_accepted` 仅表示邮件服务器已接收邮件。等待用户在 Kindle 上确认收到测试书（`Kindle for Agents Connection Test`）后，执行 `kindle --json confirm <jobId>`，直至 `kindle --json capability` 返回 `data.state: "ready"` 且 `data.ready: true`。

</details>

### 方式二：手动安装

克隆仓库后，在仓库根目录运行对应平台的安装脚本：

```powershell
# Windows
powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap.ps1
```

```bash
# macOS
bash ./scripts/bootstrap.sh
```

脚本会为当前用户注册全局 `kindle` 命令，并将 4 个内置 Skills 同步到 `~/.agents/skills/`（以及检测到的 `~/.claude/skills/`、`~/.gemini/config/skills/`）。随后可运行 `kindle setup` 进行通用 SMTP 配置，或直接指定邮箱向导（`kindle setup --provider gmail` / `kindle setup --provider qq`）。在 Kindle 设备或 Kindle App 收到测试书后执行：

```bash
kindle --json confirm <jobId>
kindle --json capability
```

### 日常投递

部署就绪后，可让 Agent 调用 `$send-to-kindle`，或在终端直接运行：

```bash
# 仅转换与校验，不实际发送
kindle --json send "<文档绝对路径>" --dry-run

# 转换、校验并投递到 Kindle
kindle --json send "<文档绝对路径>"
```

> `provider_accepted` 表示 SMTP 服务器已接收该邮件，最终出现在设备上的时间取决于 Amazon Send-to-Kindle 的同步延迟。

---

## CLI 命令

| 命令 | 说明 |
| --- | --- |
| `kindle capability` | 检查本机 Kindle 投递能力是否已 `ready` |
| `kindle setup` | 执行首次配置、重新授权与连通性测试投递 |
| `kindle send <file>` | 转换、校验并投递本地文档至 Kindle |
| `kindle jobs [jobId]` | 查询历史投递任务列表或指定任务详情 |
| `kindle confirm [jobId]` | 为已提交任务记录 Kindle 设备端确认状态 |
| `kindle doctor` | 诊断系统支持、本地状态、凭据读取与 SMTP 连通性 |
| `kindle skills [install]` | 将内置 Skills 同步至已检测到的 AI 宿主目录（支持 `--target`） |
| `kindle reset` | 清除本地配置、加密凭据与任务历史 |

所有内部状态均由 `kindle` CLI 统一维护，用户与 Agent 无需手动编辑配置文件。全局参数 `--json` 与 `--debug` 放在子命令之前或之后等效（例如 `kindle --json capability` 与 `kindle capability --json`）。

---

## 内置 Skills

仓库内置的 Agent Skills 位于 [`skills/`](skills)：

- [`kindle-for-agents`](skills/kindle-for-agents/SKILL.md)：主路由入口，读取 `capability` 后分流至配置或日常投递
- [`kindle-setup`](skills/kindle-setup/SKILL.md)：首次配置、重新授权与状态修复
- [`send-to-kindle`](skills/send-to-kindle/SKILL.md)：日常本地文档转换与投递

<details>
<summary>旧名称兼容说明（kindle-bridge）</summary>

项目早期曾命名为 `kindle-bridge`。为兼容已有安装：

- 保留旧路由 Skill [`kindle-bridge`](skills/kindle-bridge/SKILL.md) 及命令别名（`connect` → `setup`、`status` → `jobs`）。
- 本地存储目录继续沿用 `kindle-bridge` 键名，升级不会丢失已有配置或任务历史；macOS 钥匙串服务名为 `com.kindle-for-agents.smtp-credentials`。

</details>

---

## 安全与隐私

- **凭据存储**：Windows 使用当前用户 DPAPI；macOS 使用登录钥匙串（首次读写时系统可能弹出钥匙串访问提示）。
- **本地存储路径**：
  - 配置目录：Windows `%APPDATA%\kindle-bridge` ｜ macOS `~/Library/Application Support/kindle-bridge`
  - 缓存与任务目录：Windows `%LOCALAPPDATA%\kindle-bridge` ｜ macOS `~/Library/Caches/kindle-bridge`
  - 临时转换文件：隔离存放在 `%LOCALAPPDATA%\kindle-bridge\temp`（Windows）或 `~/Library/Caches/kindle-bridge/temp`（macOS），不写入调用方工作目录
- **认证边界**：Amazon 登录、OTP、验证码、QQ 安全验证与 Google 通行密钥/两步验证均由用户在官方页面直接完成。项目不部署任何中转服务器，不经手用户凭据或文档内容。

---

## 卸载

如需完整移除本工具：

1. 运行 `kindle reset` 清除本地配置、已存储凭据与任务历史。
2. 运行 `npm uninstall -g kindle-for-agents` 卸载全局 `kindle` 命令。
3. 删除 `~/.agents/skills/` 中的 4 个 Skill 目录（`kindle-for-agents`、`kindle-setup`、`send-to-kindle`、`kindle-bridge`）；如同步至 `~/.claude/skills/` 或 `~/.gemini/config/skills/`，一并移除对应目录。

---

## 本地开发

```bash
npm ci
npm run build
npm test
```

GitHub Actions 会在 Pull Request 与 `main` 分支更新时，于 **Windows 与 macOS**（`windows-latest`、`macos-latest`）及 Node.js 22 / 24 环境下自动执行安装、构建、单元测试与 `npm pack --dry-run` 检查。

---

## 问题反馈与许可

- 安装、配置、转换或投递缺陷请通过 [Bug Report 模板](https://github.com/haisean996/kindle-for-agents/issues/new?template=bug_report.yml) 提交；其他建议请前往 [Issues](https://github.com/haisean996/kindle-for-agents/issues)。
- 提交前可运行 `kindle --json doctor` 辅助定位。**发帖前请删除邮箱地址、系统用户名、本地路径与任务 ID，切勿提交密码、授权码、应用专用密码、OTP 或二维码内容。**

基于 [MIT License](LICENSE) 开源。

> 免责声明：Kindle for Agents 为非官方开源项目，与 Amazon 无隶属、赞助或背书关系。Kindle 为 Amazon.com, Inc. 或其关联公司的注册商标。
