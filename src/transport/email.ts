import nodemailer from 'nodemailer';
import { loadCredentials, CredentialStore } from '../core/credentials';
import { logger, maskEmail } from '../core/logger';
import { DeliveryResult, SendEmailOptions, Transport } from './types';

function formatSmtpErrorMessage(error: unknown, host: string, port: number): string {
  const err = error as Error & { code?: string };
  const rawMessage = err?.message || 'SMTP connection failed';
  const code = err?.code || '';
  const isNetworkOrTlsBlock = (
    code === 'ESOCKET'
    || code === 'ETIMEDOUT'
    || code === 'ECONNRESET'
    || code === 'ECONNREFUSED'
    || /disconnected before secure TLS connection was established|Greeting never received|Connection timeout|socket close|ECONNRESET|ETIMEDOUT|ECONNREFUSED/i.test(rawMessage)
  );

  if (isNetworkOrTlsBlock) {
    return `${rawMessage} (Unable to establish a secure connection to ${host}:${port}: the current network or proxy may block outbound SMTP ports 465/587. Switch to a proxy node that permits SMTP egress, allow direct access to ${host}, or try --smtp-port 587.)`;
  }

  return rawMessage;
}

export class EmailTransport implements Transport {
  private creds: CredentialStore | null = null;

  constructor(customCreds?: CredentialStore) {
    this.creds = customCreds || loadCredentials();
  }

  private getTransporter() {
    if (!this.creds || (!this.creds.smtpHost && !this.creds.smtpUser)) {
      throw new Error('No valid SMTP transport credentials found. Run kindle setup to configure delivery.');
    }

    const host = this.creds.smtpHost || 'smtp.gmail.com';
    const port = this.creds.smtpPort || 587;
    const secure = port === 465;

    return nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user: this.creds.smtpUser,
        pass: this.creds.smtpPass
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000
    });
  }

  async verify(): Promise<boolean> {
    try {
      const transporter = this.getTransporter();
      await transporter.verify();
      return true;
    } catch (error) {
      logger.warn(`SMTP verification failed: ${(error as Error).message}`);
      return false;
    }
  }

  async send(options: SendEmailOptions): Promise<DeliveryResult> {
    const host = this.creds?.smtpHost || 'smtp.gmail.com';
    const port = this.creds?.smtpPort || 587;
    try {
      const transporter = this.getTransporter();
      const fromAddr = this.creds?.smtpUser || 'kindle-for-agents@local';

      logger.info('Submitting delivery email...');
      logger.info(`  From: ${maskEmail(fromAddr)}`);
      logger.info(`  To (Kindle): ${maskEmail(options.to)}`);
      logger.info(`  Subject: ${options.subject}`);
      logger.info(`  Attachments: ${options.attachments.map(a => a.filename).join(', ')}`);

      const info = await transporter.sendMail({
        from: fromAddr,
        to: options.to,
        subject: options.subject,
        text: options.text || `Sent via Kindle for Agents at ${new Date().toISOString()}`,
        html: options.html,
        attachments: options.attachments.map(a => ({
          filename: a.filename,
          path: a.path
        }))
      });

      logger.info(`Email accepted by mail server. Message ID: ${info.messageId}`);

      return {
        success: true,
        messageId: info.messageId,
        providerAcceptedTime: new Date().toISOString()
      };
    } catch (error) {
      const errMsg = formatSmtpErrorMessage(error, host, port);
      logger.error(`Email delivery failed: ${errMsg}`);
      return {
        success: false,
        error: errMsg
      };
    }
  }
}
