import { getCredentialStorageDescription } from '../core/credentials';
import { logger, maskEmail } from '../core/logger';
import { openInSystemBrowser } from '../wizard/external-browser';
import {
  MailProviderAdapter,
  ProviderSetupContext,
  ProviderSetupResult
} from './types';

export const QQ_MAIL_URL = 'https://mail.qq.com/';
export const QQ_SMTP_HOST = 'smtp.qq.com';
export const QQ_SMTP_PORT = 465;

export function isValidQqEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith('@qq.com');
}

export function isValidQqAuthCode(code: string): boolean {
  return /^[A-Za-z0-9]{16}$/.test(code.trim());
}

export const qqProvider: MailProviderAdapter = {
  id: 'qq',
  displayName: 'QQ 邮箱',
  transport: 'smtp',
  supportsOpenTerminal: true,

  async runSetup(ctx: ProviderSetupContext): Promise<ProviderSetupResult> {
    let smtpUser = ctx.smtpUser;
    let kindleEmail = ctx.kindleEmail;

    logger.info('\n📮 QQ 邮箱连接向导');
    logger.info(`授权码只会保存在这台电脑的${getCredentialStorageDescription()}中。`);

    if (!smtpUser) {
      smtpUser = await ctx.io.askQuestion('1. 请输入你的 QQ 邮箱地址（例如 123456@qq.com）: ');
    }
    if (!isValidQqEmail(smtpUser)) {
      throw new Error('QQ 向导需要使用 @qq.com 邮箱地址');
    }

    const smtpHost = ctx.smtpHost || QQ_SMTP_HOST;
    const smtpPort = ctx.smtpPort || QQ_SMTP_PORT;

    if (!ctx.agentAssisted) {
      logger.info('\n2. 正在用系统默认浏览器打开 QQ 邮箱。');
      logger.info(`   如果浏览器没有自动打开，请访问: ${QQ_MAIL_URL}`);
      logger.info('   登录后依次查找：右上角“设置” → 左下“账号与安全” → “安全设置” → POP3/IMAP/SMTP/Exchange/CardDAV 服务。');
      logger.info('   开启服务，完成安全验证并复制生成的 16 位授权码。');
      openInSystemBrowser(QQ_MAIL_URL);
    } else {
      logger.info('\n浏览器设置已由 Agent 核对完成。');
    }

    const smtpPass = await ctx.io.askSecret(
      ctx.agentAssisted
        ? '请粘贴刚刚复制的 QQ 授权码（输入不会显示）: '
        : '3. 生成授权码后直接粘贴到这里（不会显示，也不要发送到聊天中）: '
    );
    if (!isValidQqAuthCode(smtpPass)) {
      throw new Error('QQ 邮箱授权码应为 16 位字符；请勿输入 QQ 密码或留空');
    }

    if (!ctx.agentAssisted) {
      logger.info('\n4. 正在用系统默认浏览器打开 Amazon“管理我的内容和设备”。');
      logger.info(`   如果浏览器没有自动打开，请访问: ${ctx.amazonSettingsUrl}`);
      logger.info('   在 “Manage Your Content and Devices” 页面点击右侧英文标签 “Preferences”。');
      logger.info('   展开 “Personal Document Settings”。');
      logger.info('   在 “Send-to-Kindle E-Mail Settings” 中找到你的 Kindle 接收地址。');
      logger.info(`   在 “Approved Personal Document E-mail List” 中添加 ${maskEmail(smtpUser)}。`);
      openInSystemBrowser(ctx.amazonSettingsUrl);
    }

    if (!kindleEmail) {
      kindleEmail = await ctx.io.askQuestion('5. 请粘贴你在 Amazon 页面看到的 Kindle 接收邮箱: ');
    }
    const approved = ctx.agentAssisted
      ? 'yes'
      : (await ctx.io.askQuestion('6. 是否已经把上面的 QQ 邮箱加入 Amazon 认可列表？请输入 yes 确认: ')).toLowerCase();
    if (approved !== 'yes') {
      return {
        cancelled: true,
        cancelMessage: '尚未完成 Amazon 认可发件人设置，未保存凭据，也未发送邮件',
        transport: 'smtp',
        provider: 'qq',
        senderDisplay: smtpUser,
        channelSummary: `${smtpHost}:${smtpPort}`,
        kindleEmail,
        credentials: {}
      };
    }

    return {
      transport: 'smtp',
      provider: 'qq',
      senderDisplay: smtpUser,
      channelSummary: `${smtpHost}:${smtpPort}`,
      kindleEmail,
      credentials: {
        transport: 'smtp',
        provider: 'qq',
        smtpHost,
        smtpPort,
        smtpUser,
        smtpPass,
        kindleEmail
      }
    };
  }
};
