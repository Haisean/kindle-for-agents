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
  displayName: 'QQ Mail',
  transport: 'smtp',
  supportsOpenTerminal: true,

  async runSetup(ctx: ProviderSetupContext): Promise<ProviderSetupResult> {
    let smtpUser = ctx.smtpUser;
    let kindleEmail = ctx.kindleEmail;

    logger.info('\nQQ Mail Setup');
    logger.info(`The authorization code is stored locally using ${getCredentialStorageDescription()}.`);

    if (!smtpUser) {
      smtpUser = await ctx.io.askQuestion('1. Enter your QQ Mail address (e.g., 123456@qq.com): ');
    }
    if (!isValidQqEmail(smtpUser)) {
      throw new Error('The QQ Mail provider requires a @qq.com email address');
    }

    const smtpHost = ctx.smtpHost || QQ_SMTP_HOST;
    const smtpPort = ctx.smtpPort || QQ_SMTP_PORT;

    if (!ctx.agentAssisted) {
      logger.info('\n2. Opening QQ Mail in the default browser.');
      logger.info(`   URL: ${QQ_MAIL_URL}`);
      logger.info('   Navigate: top-right Settings ("设置") -> lower-left Account & Security ("账号与安全") -> Security Settings ("安全设置") -> POP3/IMAP/SMTP/Exchange/CardDAV Service ("POP3/IMAP/SMTP/Exchange/CardDAV 服务").');
      logger.info('   Enable the service, complete verification, and copy the generated 16-character authorization code.');
      openInSystemBrowser(QQ_MAIL_URL);
    } else {
      logger.info('\nBrowser settings verified in agent-assisted mode.');
    }

    const smtpPass = await ctx.io.askSecret(
      ctx.agentAssisted
        ? 'Paste the copied QQ authorization code (input hidden) and press Enter: '
        : '3. Paste the 16-character QQ authorization code (input hidden; never send it in chat): '
    );
    if (!isValidQqAuthCode(smtpPass)) {
      throw new Error('QQ Mail authorization code must be 16 alphanumeric characters. Do not enter your QQ account password.');
    }

    if (!ctx.agentAssisted) {
      logger.info('\n4. Opening Amazon Manage Your Content and Devices in the default browser.');
      logger.info(`   URL: ${ctx.amazonSettingsUrl}`);
      logger.info('   On "Manage Your Content and Devices", click the "Preferences" tab.');
      logger.info('   Expand "Personal Document Settings".');
      logger.info('   Locate your Kindle receiving address under "Send-to-Kindle E-Mail Settings".');
      logger.info(`   Add ${maskEmail(smtpUser)} under "Approved Personal Document E-mail List".`);
      openInSystemBrowser(ctx.amazonSettingsUrl);
    }

    if (!kindleEmail) {
      kindleEmail = await ctx.io.askQuestion('5. Enter the Kindle receiving email shown on Amazon: ');
    }
    const approved = ctx.agentAssisted
      ? 'yes'
      : (await ctx.io.askQuestion('6. Confirm the QQ Mail address is listed under Amazon Approved Personal Document E-mail List (type yes to continue): ')).toLowerCase();
    if (approved !== 'yes') {
      return {
        cancelled: true,
        cancelMessage: 'Amazon approved sender confirmation was declined. No credentials were saved and no email was sent.',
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
