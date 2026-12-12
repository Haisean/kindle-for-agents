import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearCredentials,
  ensureCredentialStorageSupported,
  getCredentialsPath,
  loadCredentials,
  saveCredentials
} from '../src/core/credentials';

describe('Windows credential protection', () => {
  const originalConfigDir = process.env.KINDLE_BRIDGE_CONFIG_DIR;
  let tempConfigDir = '';

  beforeEach(() => {
    tempConfigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kindle-bridge-credentials-'));
    process.env.KINDLE_BRIDGE_CONFIG_DIR = tempConfigDir;
  });

  afterEach(() => {
    if (process.platform === 'win32') {
      clearCredentials();
    }
    if (originalConfigDir === undefined) delete process.env.KINDLE_BRIDGE_CONFIG_DIR;
    else process.env.KINDLE_BRIDGE_CONFIG_DIR = originalConfigDir;
    fs.rmSync(tempConfigDir, { recursive: true, force: true });
  });

  it.runIf(process.platform === 'win32')(
    'round-trips credentials without storing the authorization code in plaintext',
    () => {
      const credentials = {
        smtpHost: 'smtp.example.com',
        smtpPort: 465,
        smtpUser: 'reader@example.com',
        smtpPass: 'secret-auth-code',
        kindleEmail: 'reader@kindle.com'
      };

      saveCredentials(credentials);

      const stored = fs.readFileSync(getCredentialsPath(), 'utf8');
      expect(stored).not.toContain(credentials.smtpPass);
      expect(stored).not.toContain(credentials.smtpUser);
      expect(loadCredentials()).toEqual(credentials);
    },
    15000
  );

  it('rejects platforms without an implemented system credential store', () => {
    expect(() => ensureCredentialStorageSupported('linux')).toThrow(
      'Secure credential storage is currently supported only on Windows and macOS'
    );
  });
});
