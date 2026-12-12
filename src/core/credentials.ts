import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { MailProvider } from '../types';
import { getConfigDir } from './config';

interface EncryptedCredentialPayload {
  version: 2;
  provider: 'windows-dpapi-current-user' | 'macos-keychain-current-user';
  data?: string;
  service?: string;
  account?: string;
}

export interface CredentialStore {
  transport?: 'smtp' | 'user-oauth';
  provider?: MailProvider;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  oauthRefreshToken?: string;
  kindleEmail?: string;
}

export function hasCompleteCredentials(creds: CredentialStore | null | undefined): boolean {
  if (!creds || !creds.kindleEmail) {
    return false;
  }

  return Boolean(
    creds.smtpHost
    && creds.smtpPort
    && creds.smtpUser
    && creds.smtpPass
  );
}

export function getCredentialsPath(): string {
  return path.join(getConfigDir(), 'credentials.enc');
}

const MACOS_KEYCHAIN_SERVICE = 'com.kindle-for-agents.smtp-credentials';
const MACOS_KEYCHAIN_ACCOUNT = 'current-user';
const MACOS_KEYCHAIN_PAYLOAD_PREFIX = 'kindle-for-agents:v1:';

function getMacOSKeychainService(): string {
  return process.env.KINDLE_FOR_AGENTS_KEYCHAIN_SERVICE || MACOS_KEYCHAIN_SERVICE;
}

export function getCredentialStorageDescription(): string {
  if (process.platform === 'win32') {
    return 'Windows current-user DPAPI';
  }
  if (process.platform === 'darwin') {
    return 'macOS login Keychain';
  }
  return 'unsupported platform credential store';
}

export function ensureCredentialStorageSupported(
  platform: NodeJS.Platform = process.platform
): void {
  if (platform !== 'win32' && platform !== 'darwin') {
    throw new Error('Secure credential storage is currently supported only on Windows and macOS');
  }
}

function runPowerShell(script: string, input: string): string {
  // PowerShell 7 module paths can make Windows PowerShell load incompatible
  // security modules. Let the child rebuild its own default module search path.
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === 'psmodulepath') delete env[key];
  }
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      input,
      env,
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 1024 * 1024
    }
  );

  if (result.status !== 0) {
    throw new Error('Windows DPAPI credential operation failed');
  }

  return result.stdout.trim();
}

function runSecurity(args: string[], allowMissing = false): string {
  const result = spawnSync('security', args, {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024
  });

  if (result.status !== 0) {
    const details = `${result.stderr || ''} ${result.stdout || ''}`;
    if (allowMissing && /could not be found|item not found/i.test(details)) {
      return '';
    }
    throw new Error('macOS Keychain credential operation failed');
  }

  return result.stdout.trim();
}

function runSecurityInteractive(command: string): void {
  const result = spawnSync('security', ['-i'], {
    input: `${command}\n`,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024
  });

  if (result.status !== 0) {
    throw new Error('macOS Keychain credential operation failed');
  }
}

function protectForCurrentWindowsUser(plainText: string): string {
  if (process.platform !== 'win32') {
    throw new Error('Windows DPAPI credential storage is supported only on Windows');
  }

  const input = Buffer.from(plainText, 'utf8').toString('base64');
  const script = [
    '$inputB64 = [Console]::In.ReadToEnd().Trim()',
    '$plain = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($inputB64))',
    '$secure = ConvertTo-SecureString $plain -AsPlainText -Force',
    'ConvertFrom-SecureString $secure'
  ].join('; ');

  return runPowerShell(script, input);
}

function unprotectForCurrentWindowsUser(cipherText: string): string {
  if (process.platform !== 'win32') {
    throw new Error('Windows DPAPI credential storage is supported only on Windows');
  }

  const script = [
    '$cipher = [Console]::In.ReadToEnd().Trim()',
    '$secure = ConvertTo-SecureString $cipher',
    '$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)',
    'try {',
    '  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)',
    '  [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($plain))',
    '} finally {',
    '  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)',
    '}'
  ].join('; ');

  const output = runPowerShell(script, cipherText);
  return Buffer.from(output, 'base64').toString('utf8');
}

function saveToMacOSKeychain(creds: CredentialStore, service = getMacOSKeychainService()): void {
  // `security add-generic-password -w <password>` exposes the password through
  // the child process argv. Interactive mode accepts the command over stdin,
  // keeping the credential payload out of process listings. Base64 also makes
  // the value safe for the interactive command parser.
  const encodedPayload = MACOS_KEYCHAIN_PAYLOAD_PREFIX
    + Buffer.from(JSON.stringify(creds), 'utf8').toString('base64');
  runSecurityInteractive([
    'add-generic-password',
    '-a', MACOS_KEYCHAIN_ACCOUNT,
    '-s', service,
    '-w', encodedPayload,
    '-U'
  ].join(' '));
}

function loadFromMacOSKeychain(service = getMacOSKeychainService()): CredentialStore {
  const plainText = runSecurity([
    'find-generic-password',
    '-a', MACOS_KEYCHAIN_ACCOUNT,
    '-s', service,
    '-w'
  ]);
  const serialized = plainText.startsWith(MACOS_KEYCHAIN_PAYLOAD_PREFIX)
    ? Buffer.from(
      plainText.slice(MACOS_KEYCHAIN_PAYLOAD_PREFIX.length),
      'base64'
    ).toString('utf8')
    : plainText;
  return JSON.parse(serialized) as CredentialStore;
}

function clearMacOSKeychain(service = getMacOSKeychainService()): void {
  runSecurity([
    'delete-generic-password',
    '-a', MACOS_KEYCHAIN_ACCOUNT,
    '-s', service
  ], true);
}

export function saveCredentials(creds: CredentialStore): void {
  ensureCredentialStorageSupported();
  const configDir = getConfigDir();
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true });
  }

  let payload: EncryptedCredentialPayload;
  const macService = getMacOSKeychainService();
  if (process.platform === 'win32') {
    payload = {
      version: 2,
      provider: 'windows-dpapi-current-user',
      data: protectForCurrentWindowsUser(JSON.stringify(creds))
    };
  } else if (process.platform === 'darwin') {
    saveToMacOSKeychain(creds, macService);
    payload = {
      version: 2,
      provider: 'macos-keychain-current-user',
      service: macService,
      account: MACOS_KEYCHAIN_ACCOUNT
    };
  } else {
    throw new Error('Unsupported platform for credential storage');
  }

  try {
    fs.writeFileSync(getCredentialsPath(), JSON.stringify(payload, null, 2), {
      encoding: 'utf-8',
      mode: 0o600
    });
  } catch (error) {
    if (process.platform === 'darwin') {
      clearMacOSKeychain(macService);
    }
    throw error;
  }
}

export function loadCredentials(): CredentialStore | null {
  const credentialsPath = getCredentialsPath();
  if (!fs.existsSync(credentialsPath)) {
    return null;
  }

  try {
    const raw = fs.readFileSync(credentialsPath, 'utf-8');
    const payload = JSON.parse(raw) as EncryptedCredentialPayload;
    if (payload.version !== 2) {
      throw new Error('Unsupported legacy credential format. Re-run kindle setup.');
    }
    if (payload.provider === 'windows-dpapi-current-user' && payload.data) {
      return JSON.parse(unprotectForCurrentWindowsUser(payload.data)) as CredentialStore;
    }
    const macService = getMacOSKeychainService();
    if (
      payload.provider === 'macos-keychain-current-user'
      && payload.service === macService
      && payload.account === MACOS_KEYCHAIN_ACCOUNT
    ) {
      return loadFromMacOSKeychain(macService);
    }
    throw new Error('Unsupported credential payload format. Re-run kindle setup.');
  } catch (err) {
    return null;
  }
}

export function clearCredentials(): void {
  if (process.platform === 'darwin') {
    clearMacOSKeychain();
  }
  const credentialsPath = getCredentialsPath();
  if (fs.existsSync(credentialsPath)) {
    fs.unlinkSync(credentialsPath);
  }
}
