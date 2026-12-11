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
    `不支持的邮箱向导：${provider}。当前支持的 --provider 值：${SUPPORTED_PROVIDERS.join(', ')}`
  );
}

export function getProviderAdapter(provider: MailProvider): MailProviderAdapter {
  return PROVIDER_MAP[provider];
}

export * from './types';
export * from './qq';
export * from './gmail';
