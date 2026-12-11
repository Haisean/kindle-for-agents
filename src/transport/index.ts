import { CredentialStore, loadCredentials } from '../core/credentials';
import { EmailTransport } from './email';
import { Transport } from './types';

export function createTransport(customCreds?: CredentialStore): Transport {
  const creds = customCreds || loadCredentials() || undefined;
  return new EmailTransport(creds);
}

export { EmailTransport } from './email';
export * from './types';
