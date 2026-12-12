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
      throw new Error('Agent-assisted setup requires --kindle-email with the verified Kindle receiving address');
    }

    const smtpUser = (ctx.smtpUser?.trim() || await ctx.io.askQuestion(
      'Enter your Gmail or Google Workspace sender address: '
    )).trim();
    if (!isValidGmailAddress(smtpUser)) {
      throw new Error('Enter a valid Gmail or Google Workspace sender email address');
    }

    const smtpHost = ctx.smtpHost || GMAIL_SMTP_HOST;
    const smtpPort = ctx.smtpPort || GMAIL_SMTP_PORT;

    if (!ctx.agentAssisted) {
      logger.info(`\nOpening Google App passwords in the default browser (${GMAIL_APP_PASSWORDS_URL}).`);
      openInSystemBrowser(GMAIL_APP_PASSWORDS_URL);
      logger.info('Complete identity verification on the Google page if prompted.');
      logger.info(`App passwords require 2-Step Verification. If disabled, open ${GMAIL_SECURITY_URL}, go to "Security & sign-in" -> "2-Step Verification", enable it, and return to App passwords.`);
      logger.info('Enter "Kindle for Agents" under "App name", click "Create", and copy the 16-letter App Password.');
    }

    const rawPassword = await ctx.io.askSecret(
      ctx.agentAssisted
        ? 'Paste the copied Gmail App Password (input hidden) and press Enter: '
        : 'Paste the 16-letter Google App Password (input hidden) and press Enter: '
    );
    if (!isValidGmailAppPassword(rawPassword)) {
      throw new Error('Gmail App Password must be 16 letters. Enable 2-Step Verification and generate an App Password on Google; do not enter your Google account login password.');
    }

    if (!ctx.agentAssisted) {
      logger.info(`\nOpening Amazon settings in the default browser (${ctx.amazonSettingsUrl}).`);
      openInSystemBrowser(ctx.amazonSettingsUrl);
      logger.info('Open "Preferences" and expand "Personal Document Settings".');
      logger.info('Locate your Kindle receiving address under "Send-to-Kindle E-Mail Settings".');
      logger.info(`Verify or add ${maskEmail(smtpUser)} under "Approved Personal Document E-mail List".`);
    }

    if (!kindleEmail) {
      kindleEmail = (await ctx.io.askQuestion('Enter the Kindle receiving email shown on Amazon: ')).trim();
    }

    const result: Omit<ProviderSetupResult, 'credentials'> = {
      transport: 'smtp',
      provider: 'gmail',
      senderDisplay: smtpUser,
      channelSummary: `${smtpHost}:${smtpPort}`,
      kindleEmail
    };

    if (!ctx.agentAssisted) {
      const approved = await ctx.io.askQuestion('Confirm the sender address is listed under Amazon Approved Personal Document E-mail List (type yes to continue): ');
      if (approved.trim().toLowerCase() !== 'yes') {
        return {
          ...result,
          cancelled: true,
          cancelMessage: 'Amazon approved sender confirmation was declined. No credentials were saved and no email was sent.',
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
