import fs from 'fs';
import { loadConfig, getConfigPath } from './config';
import { hasCompleteCredentials, loadCredentials } from './credentials';
import { CapabilityStatus } from '../types';

export function getCapabilityStatus(): CapabilityStatus {
  const configExists = fs.existsSync(getConfigPath());
  const config = loadConfig();
  const credentials = loadCredentials();
  const credentialsAvailable = hasCompleteCredentials(credentials);

  let state = config.capabilityState;
  let nextAction: string | undefined;

  if (!configExists && !credentialsAvailable) {
    state = 'needs_setup';
    nextAction = 'Run kindle setup to complete initial configuration and test delivery.';
  } else if (!credentialsAvailable) {
    state = 'needs_reauth';
    nextAction = 'Re-run kindle setup to update the mailbox authorization code or App Password.';
  } else if (!config.connectedAt) {
    state = 'needs_repair';
    nextAction = 'Run kindle doctor to inspect local state, then re-run kindle setup.';
  } else if (!config.deviceVerified || config.capabilityState !== 'ready') {
    state = 'awaiting_device_confirmation';
    nextAction = 'Confirm receipt of the test book on your Kindle device or Kindle app, then run kindle confirm.';
  }

  const ready = state === 'ready' && credentialsAvailable && config.deviceVerified;

  return {
    schemaVersion: 1,
    installed: true,
    state: ready ? 'ready' : state,
    ready,
    provider: config.provider,
    credentialsAvailable,
    kindleAddressMasked: config.kindleAddressMasked,
    deviceVerified: config.deviceVerified,
    setupVersion: config.setupVersion,
    connectedAt: config.connectedAt,
    lastVerifiedAt: config.lastVerifiedAt,
    nextAction: ready ? 'Ready to run kindle send <file>.' : nextAction
  };
}
