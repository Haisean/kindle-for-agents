import { CredentialStore } from '../core/credentials';
import { MailProvider } from '../types';

export interface SetupPromptIO {
  askQuestion: (query: string) => Promise<string>;
  askSecret: (query: string) => Promise<string>;
}

export interface ProviderSetupContext {
  io: SetupPromptIO;
  isJson: boolean;
  agentAssisted: boolean;
  testSendConfirmed: boolean;
  amazonRegion: string;
  amazonSettingsUrl: string;
  smtpUser?: string;
  smtpHost?: string;
  smtpPort?: number;
  kindleEmail?: string;
}

export interface ProviderSetupResult {
  cancelled?: boolean;
  cancelMessage?: string;
  transport: 'smtp' | 'user-oauth';
  provider: MailProvider;
  senderDisplay: string;
  channelSummary: string;
  kindleEmail: string;
  credentials: CredentialStore;
}

export interface MailProviderAdapter {
  readonly id: MailProvider;
  readonly displayName: string;
  readonly transport: 'smtp' | 'user-oauth';
  readonly supportsOpenTerminal: boolean;
  runSetup(ctx: ProviderSetupContext): Promise<ProviderSetupResult>;
}
