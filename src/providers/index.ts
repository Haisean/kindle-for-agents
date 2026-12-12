import { MailProvider } from '../types';
import { gmailProvider } from './gmail';
import { qqProvider } from './qq';
import { MailProviderAdapter } from './types';

export const SUPPORTED_PROVIDERS: readonly MailProvider[] = ['qq', 'gmail'] as const;

const PROVIDER_MAP: Record<MailProvider, MailProviderAdapter> = {
  qq: qqProvider,
  gmail: gmailProvider
};

export function normalizeProviderName(provider?: string): MailProvider | undefined {
  if (!provider) {
    return undefined;
  }
  const normalized = provider.trim().toLowerCase();
  if (normalized === 'qq' || normalized === 'gmail') {
    return normalized;
  }
  throw new Error(
    `Unsupported mail provider: ${provider}. Supported --provider values: ${SUPPORTED_PROVIDERS.join(', ')}`
  );
}

export function getProviderAdapter(provider: MailProvider): MailProviderAdapter {
  return PROVIDER_MAP[provider];
}

export * from './types';
export * from './qq';
export * from './gmail';
