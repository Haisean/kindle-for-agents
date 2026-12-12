import { describe, it, expect, vi } from 'vitest';
import nodemailer from 'nodemailer';
import { EmailTransport } from '../src/transport/email';

describe('Email Transport Layer', () => {
  it('should instantiate and reject unconfigured transport safely', async () => {
    const transport = new EmailTransport({});
    const res = await transport.send({
      to: 'test@kindle.com',
      subject: 'Test Subject',
      attachments: []
    });

    expect(res.success).toBe(false);
    expect(res.error).toContain('No valid SMTP transport credentials');
  });

  it('adds proxy/port guidance when SMTP TLS handshake disconnects before auth', async () => {
    const spy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: vi.fn().mockRejectedValue(
        Object.assign(
          new Error('Client network socket disconnected before secure TLS connection was established'),
          { code: 'ESOCKET' }
        )
      ),
      verify: vi.fn()
    } as unknown as ReturnType<typeof nodemailer.createTransport>);

    try {
      const transport = new EmailTransport({
        smtpHost: 'smtp.gmail.com',
        smtpPort: 465,
        smtpUser: 'reader@gmail.com',
        smtpPass: 'abcdefghijklmnop',
        kindleEmail: 'reader@kindle.com'
      });

      const res = await transport.send({
        to: 'reader@kindle.com',
        subject: 'Test Subject',
        attachments: []
      });

      expect(res.success).toBe(false);
      expect(res.error).toContain('smtp.gmail.com:465');
      expect(res.error).toContain('SMTP ports 465/587');
    } finally {
      spy.mockRestore();
    }
  });
});
