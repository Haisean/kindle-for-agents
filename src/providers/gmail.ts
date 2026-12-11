import { logger, maskEmail } from '../core/logger';
import { openInSystemBrowser } from '../wizard/external-browser';
import {
  MailProviderAdapter,
  ProviderSetupContext,
  ProviderSetupResult
} from './types';

export const GMAIL_APP_PASSWORDS_URL = 'https://myaccount.google.com/apppasswords';
export const GMAIL_SECURITY_URL = 'https://myaccount.google.com/security';
export const GMAIL_SMTP_HOST = 'smtp.gmail.com';
export const GMAIL_SMTP_PORT = 465;

export function normalizeGmailAppPassword(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

export function isValidGmailAppPassword(raw: string): boolean {
  return /^[A-Za-z]{16}$/.test(normalizeGmailAppPassword(raw));
}

export function isValidGmailAddress(email: string): boolean {
  const parts = email.trim().split('@');
  if (parts.length !== 2) {
    return false;
  }

  const [local, domain] = parts;
  return local.split('.').every(part => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i.test(part))
    && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain);
}

export const gmailProvider: MailProviderAdapter = {
  id: 'gmail',
  displayName: 'Gmail',
  transport: 'smtp',
  supportsOpenTerminal: true,

  async runSetup(ctx: ProviderSetupContext): Promise<ProviderSetupResult> {
    let kindleEmail = ctx.kindleEmail?.trim();
    if (ctx.agentAssisted && !kindleEmail) {
      throw new Error('Agent 辅助配置需要使用 --kindle-email 提供已核对的 Kindle 接收邮箱');
    }

    const smtpUser = (ctx.smtpUser?.trim() || await ctx.io.askQuestion(
      '请输入 Gmail 或 Google Workspace 发件邮箱地址。 '
    )).trim();
    if (!isValidGmailAddress(smtpUser)) {
      throw new Error('请输入有效的 Gmail 或 Google Workspace 发件邮箱地址');
    }

    const smtpHost = ctx.smtpHost || GMAIL_SMTP_HOST;
    const smtpPort = ctx.smtpPort || GMAIL_SMTP_PORT;

    if (!ctx.agentAssisted) {
      logger.info(`\n正在用系统默认浏览器打开 Google 应用专用密码页面。也可直接访问 ${GMAIL_APP_PASSWORDS_URL}`);
      openInSystemBrowser(GMAIL_APP_PASSWORDS_URL);
      logger.info('若 Google 要求重新验证身份，请在 Google 页面上完成验证。');
      logger.info(`应用专用密码需要开启两步验证。若尚未开启，请前往 ${GMAIL_SECURITY_URL}，在“安全性与登录”（Security & sign-in）中选择“两步验证”（2-Step Verification），完成后重开应用专用密码页面。`);
      logger.info('在“应用名称”（App name）填写 Kindle for Agents，点击“创建”（Create），复制显示的 16 个字母。');
    }

    const rawPassword = await ctx.io.askSecret(
      ctx.agentAssisted
        ? '请粘贴刚复制的 Gmail 应用专用密码（输入不会显示），然后按 Enter。 '
        : '请将 Google 生成的 16 字母应用专用密码粘贴到此处（输入不会显示），然后按 Enter。 '
    );
    if (!isValidGmailAppPassword(rawPassword)) {
      throw new Error('Gmail 应用专用密码应由 16 个字母组成。请先开启两步验证并在 Google 页面生成应用专用密码。请勿输入 Google 账号的登录密码。');
    }

    if (!ctx.agentAssisted) {
      logger.info(`\n正在用系统默认浏览器打开 Amazon 设置。也可直接访问 ${ctx.amazonSettingsUrl}`);
      openInSystemBrowser(ctx.amazonSettingsUrl);
      logger.info('打开 “Preferences”，展开 “Personal Document Settings”。');
      logger.info('在 “Send-to-Kindle E-Mail Settings” 查找 Kindle 接收邮箱。');
      logger.info(`在 “Approved Personal Document E-mail List” 中核对或添加 ${maskEmail(smtpUser)}。`);
    }

    if (!kindleEmail) {
      kindleEmail = (await ctx.io.askQuestion('请输入 Amazon 页面显示的 Kindle 接收邮箱。 ')).trim();
    }

    const result: Omit<ProviderSetupResult, 'credentials'> = {
      transport: 'smtp',
      provider: 'gmail',
      senderDisplay: smtpUser,
      channelSummary: `${smtpHost}:${smtpPort}`,
      kindleEmail
    };

    if (!ctx.agentAssisted) {
      const approved = await ctx.io.askQuestion('发件邮箱已在 Amazon 认可列表中？请输入 yes 确认。 ');
      if (approved.trim().toLowerCase() !== 'yes') {
        return {
          ...result,
          cancelled: true,
          cancelMessage: '尚未确认 Amazon 认可发件人设置，未保存凭据，也未发送邮件',
          credentials: {}
        };
      }
    }

    return {
      ...result,
      credentials: {
        transport: 'smtp',
        provider: 'gmail',
        smtpHost,
        smtpPort,
        smtpUser,
        smtpPass: normalizeGmailAppPassword(rawPassword),
        kindleEmail
      }
    };
  }
};
