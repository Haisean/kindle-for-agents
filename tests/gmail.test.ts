import { beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../src/core/logger';
import { normalizeProviderName } from '../src/providers';
import {
  GMAIL_APP_PASSWORDS_URL,
  GMAIL_SECURITY_URL,
  gmailProvider,
  isValidGmailAddress,
  isValidGmailAppPassword,
  normalizeGmailAppPassword
} from '../src/providers/gmail';
import type { ProviderSetupContext } from '../src/providers/types';
import { openInSystemBrowser } from '../src/wizard/external-browser';
import { buildMacSetupCommand } from '../src/wizard/terminal';

vi.mock('../src/core/logger', async importOriginal => {
  const original = await importOriginal<typeof import('../src/core/logger')>();
  return { ...original, logger: { info: vi.fn() } };
});

vi.mock('../src/wizard/external-browser', () => ({ openInSystemBrowser: vi.fn() }));

const syntheticAppPassword = 'abcdefghijklmnop';
const groupedAppPassword = 'abcd efgh ijkl mnop';
const gmailAddress = 'reader@gmail.com';
const kindleEmail = 'reader@kindle.com';
const amazonSettingsUrl = 'https://www.amazon.com/hz/mycd/myx';

describe('Gmail App Password', () => {
  it.each([
    groupedAppPassword,
    'abcd-efgh-ijkl-mnop',
    ' \t abcd efgh\nijkl\u00a0mnop \r\n',
    'abcd - efgh-ijkl - mnop'
  ])('removes whitespace and hyphens from %j', raw => {
    expect(normalizeGmailAppPassword(raw)).toBe(syntheticAppPassword);
  });

  it.each([syntheticAppPassword, groupedAppPassword, 'ABCD-EfGh-ijkl-MNOP'])(
    'accepts sixteen letters in %j',
    raw => expect(isValidGmailAppPassword(raw)).toBe(true)
  );

  it.each([
    'abcdefghijklmno',
    'abcdefghijklmnopq',
    'abcd efgh ijkl mno1',
    '1234 5678 9012 3456',
    'ExamplePassword1!',
    'ábcd efgh ijkl mnop',
    'abcd.efgh ijkl mnop',
    ' \t - '
  ])('rejects invalid input %j', raw => expect(isValidGmailAppPassword(raw)).toBe(false));
});

describe('Gmail sender address', () => {
  it.each([
    gmailAddress,
    'reader@googlemail.com',
    'reader@workspace.example.com',
    ' reader.work+kindle@Workspace.Example.COM '
  ])('accepts %j', address => expect(isValidGmailAddress(address)).toBe(true));

  it.each([
    '',
    'reader',
    'reader@gmail',
    '@gmail.com',
    'reader@.com',
    'reader@-workspace.example.com',
    'reader@workspace..com',
    'reader@@gmail.com',
    'read er@gmail.com',
    'reader..test@gmail.com',
    'Reader <reader@gmail.com>'
  ])('rejects %j', address => expect(isValidGmailAddress(address)).toBe(false));
});

describe('Gmail setup', () => {
  const askQuestion = vi.fn<ProviderSetupContext['io']['askQuestion']>();
  const askSecret = vi.fn<ProviderSetupContext['io']['askSecret']>();
  const context: ProviderSetupContext = {
    io: { askQuestion, askSecret },
    isJson: false,
    agentAssisted: false,
    testSendConfirmed: false,
    amazonRegion: 'amazon.com',
    amazonSettingsUrl
  };

  beforeEach(() => {
    vi.clearAllMocks();
    askQuestion.mockReset();
    askSecret.mockReset().mockResolvedValue(groupedAppPassword);
  });

  it('returns SMTP credentials with one hidden prompt in Agent-assisted mode', async () => {
    const result = await gmailProvider.runSetup({
      ...context,
      agentAssisted: true,
      testSendConfirmed: true,
      smtpUser: gmailAddress,
      kindleEmail
    });

    expect(result).toEqual({
      transport: 'smtp',
      provider: 'gmail',
      senderDisplay: gmailAddress,
      channelSummary: 'smtp.gmail.com:465',
      kindleEmail,
      credentials: {
        transport: 'smtp',
        provider: 'gmail',
        smtpHost: 'smtp.gmail.com',
        smtpPort: 465,
        smtpUser: gmailAddress,
        smtpPass: syntheticAppPassword,
        kindleEmail
      }
    });
    expect(askSecret).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('input hidden'));
    expect(askQuestion).not.toHaveBeenCalled();
    expect(openInSystemBrowser).not.toHaveBeenCalled();
  });

  it('preserves an explicit SMTP host and port', async () => {
    const result = await gmailProvider.runSetup({
      ...context,
      agentAssisted: true,
      testSendConfirmed: true,
      smtpUser: 'reader@workspace.example.com',
      smtpHost: 'smtp.example.com',
      smtpPort: 587,
      kindleEmail
    });

    expect(result.channelSummary).toBe('smtp.example.com:587');
    expect(result.credentials).toMatchObject({
      smtpHost: 'smtp.example.com',
      smtpPort: 587,
      smtpUser: 'reader@workspace.example.com'
    });
  });

  it('opens Google then Amazon and collects missing addresses in interactive mode', async () => {
    askQuestion.mockResolvedValueOnce(gmailAddress).mockResolvedValueOnce(kindleEmail).mockResolvedValueOnce(' YES ');

    const result = await gmailProvider.runSetup(context);

    expect(result.credentials).toMatchObject({ smtpUser: gmailAddress, smtpPass: syntheticAppPassword, kindleEmail });
    expect(openInSystemBrowser).toHaveBeenCalledTimes(2);
    expect(openInSystemBrowser).toHaveBeenNthCalledWith(1, GMAIL_APP_PASSWORDS_URL);
    expect(openInSystemBrowser).toHaveBeenNthCalledWith(2, amazonSettingsUrl);
    expect(askSecret).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('16-letter'));
    expect(askQuestion).toHaveBeenCalledTimes(3);
    expect(askQuestion).toHaveBeenNthCalledWith(1, expect.stringContaining('Google Workspace'));
    expect(askQuestion).toHaveBeenNthCalledWith(2, expect.stringContaining('Kindle receiving email'));
    expect(askQuestion).toHaveBeenNthCalledWith(3, expect.stringContaining('yes'));
    expect(vi.mocked(logger.info).mock.calls.flat().join('\n')).toContain(GMAIL_SECURITY_URL);
    for (const label of [
      'Preferences',
      'Personal Document Settings',
      'Send-to-Kindle E-Mail Settings',
      'Approved Personal Document E-mail List'
    ]) {
      expect(logger.info).toHaveBeenCalledWith(expect.stringContaining(label));
    }
  });

  it('cancels without returning credentials when Amazon approval is declined', async () => {
    askQuestion.mockResolvedValueOnce('no');

    await expect(gmailProvider.runSetup({ ...context, smtpUser: gmailAddress, kindleEmail })).resolves.toEqual({
      cancelled: true,
      cancelMessage: expect.stringContaining('Amazon'),
      transport: 'smtp',
      provider: 'gmail',
      senderDisplay: gmailAddress,
      channelSummary: 'smtp.gmail.com:465',
      kindleEmail,
      credentials: {}
    });
    expect(askQuestion).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('yes'));
  });

  it('rejects invalid passwords before Amazon opens', async () => {
    askSecret.mockResolvedValueOnce('ExamplePassword1!');

    await expect(gmailProvider.runSetup({ ...context, smtpUser: gmailAddress, kindleEmail }))
      .rejects.toThrow(/16 letters.*2-Step Verification.*login password/);
    expect(openInSystemBrowser).toHaveBeenCalledExactlyOnceWith(GMAIL_APP_PASSWORDS_URL);
    expect(askQuestion).not.toHaveBeenCalled();
  });

  it('rejects malformed sender addresses before opening the browser or requesting the secret', async () => {
    await expect(gmailProvider.runSetup({ ...context, smtpUser: 'reader@workspace', kindleEmail }))
      .rejects.toThrow(/valid.*sender email address/);
    expect(openInSystemBrowser).not.toHaveBeenCalled();
    expect(askSecret).not.toHaveBeenCalled();
  });

  it('requires the verified Kindle address before requesting the secret in Agent-assisted mode', async () => {
    await expect(gmailProvider.runSetup({ ...context, agentAssisted: true, smtpUser: gmailAddress }))
      .rejects.toThrow('--kindle-email');
    expect(askSecret).not.toHaveBeenCalled();
    expect(askQuestion).not.toHaveBeenCalled();
  });
});

describe('Gmail CLI routing', () => {
  it.each(['gmail', ' GmAiL '])('normalizes provider %j', provider => {
    expect(normalizeProviderName(provider)).toBe('gmail');
  });

  it('builds the Agent-assisted command for the Gmail terminal', () => {
    expect(buildMacSetupCommand({ provider: 'gmail', smtpUser: gmailAddress, kindleEmail })).toBe(
      "'kindle' 'setup' '--provider' 'gmail' '--agent-assisted' '--test-send-confirmed' "
      + "'--smtp-user' 'reader@gmail.com' '--kindle-email' 'reader@kindle.com' '--region' 'amazon.com'"
    );
  });
});
