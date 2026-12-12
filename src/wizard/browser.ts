import path from 'path';
import fs from 'fs';
import { logger } from '../core/logger';
import { AMAZON_REGION, getAmazonSettingsUrl } from '../core/amazon';
import { getProductStateDir } from '../core/paths';
import { openInSystemBrowser } from './external-browser';

export function getBrowserProfileDir(): string {
  // Keep the historical storage key so the dedicated browser profile path stays stable if needed.
  const profileDir = path.join(getProductStateDir(), 'browser-profile');
  if (!fs.existsSync(profileDir)) {
    fs.mkdirSync(profileDir, { recursive: true });
  }
  return profileDir;
}

export function launchAmazonWizard(region: string = AMAZON_REGION): string {
  const amazonUrl = getAmazonSettingsUrl(region);
  logger.info('Opening Amazon Send-to-Kindle settings in the default browser...');
  logger.info(`  URL: ${amazonUrl}`);
  openInSystemBrowser(amazonUrl);
  return amazonUrl;
}
