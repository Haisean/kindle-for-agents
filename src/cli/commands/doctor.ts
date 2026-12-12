import fs from 'fs';
import path from 'path';
import { Command } from 'commander';
import { loadConfig, getConfigPath } from '../../core/config';
import {
  ensureCredentialStorageSupported,
  getCredentialStorageDescription,
  hasCompleteCredentials,
  loadCredentials
} from '../../core/credentials';
import { getJobsDir, listRecentJobs } from '../../core/tracker';
import { logger } from '../../core/logger';
import { getProductTempDir } from '../../core/paths';
import { createTransport } from '../../transport';
import { MachineOutput } from '../../types';
import { getCapabilityStatus } from '../../core/capability';

export interface DoctorCheckItem {
  name: string;
  passed: boolean;
  message: string;
}

export function registerDoctorCommand(program: Command) {
  program
    .command('doctor')
    .description('Diagnose local environment, credentials, and delivery channel')
    .option('--json', 'Output machine-readable JSON')
    .option('--debug', 'Enable verbose redacted debug logs')
    .action(async (_options: { json?: boolean; debug?: boolean }, cmd: Command) => {
      const globalOpts = cmd.optsWithGlobals<{ json?: boolean; debug?: boolean }>();
      const isJson = Boolean(globalOpts.json || program.opts().json);
      const isDebug = Boolean(globalOpts.debug || program.opts().debug);
      logger.setJsonMode(isJson);
      logger.setDebug(isDebug);

      const checks: DoctorCheckItem[] = [];

      try {
        ensureCredentialStorageSupported();
        checks.push({
          name: 'Platform support',
          passed: true,
          message: `${process.platform === 'darwin' ? 'macOS' : 'Windows'} secure credential storage is available`
        });
      } catch (err) {
        checks.push({
          name: 'Platform support',
          passed: false,
          message: (err as Error).message
        });
      }

      const capability = getCapabilityStatus();
      checks.push({
        name: 'Capability state',
        passed: capability.ready,
        message: capability.ready
          ? 'Capability is ready for routine delivery'
          : `Capability not ready (${capability.state}): ${capability.nextAction}`
      });

      // 1. Internal state check
      try {
        const configPath = getConfigPath();
        if (fs.existsSync(configPath)) {
          const config = loadConfig();
          checks.push({
            name: 'Configuration state',
            passed: !!config.connectedAt,
            message: config.connectedAt
              ? 'Configuration is valid'
              : 'Configuration exists but setup is incomplete. Run kindle setup.'
          });
        } else {
          checks.push({
            name: 'Configuration state',
            passed: false,
            message: 'Configuration has not been created. Run kindle setup.'
          });
        }
      } catch (err) {
        checks.push({
          name: 'Configuration state',
          passed: false,
          message: `Configuration is corrupted: ${(err as Error).message}`
        });
      }

      // 2. Credentials Store Check
      try {
        const creds = loadCredentials();
        const complete = hasCompleteCredentials(creds);
        if (complete) {
          checks.push({
            name: 'Credential storage',
            passed: true,
            message: `Credentials loaded from ${getCredentialStorageDescription()}`
          });

          const transportAvailable = await createTransport(creds!).verify();
          checks.push({
            name: 'Delivery transport',
            passed: transportAvailable,
            message: transportAvailable
              ? 'SMTP authentication and transport verified'
              : 'SMTP authentication or connectivity failed. Re-run kindle setup.'
          });
        } else {
          checks.push({
            name: 'Credential storage',
            passed: false,
            message: 'Complete delivery credentials are not configured. Run kindle setup.'
          });
        }
      } catch (err) {
        checks.push({
          name: 'Credential storage',
          passed: false,
          message: `Failed to read credentials: ${(err as Error).message}`
        });
      }

      // 3. Temporary / Jobs Directory Write Access Check
      try {
        const jobsDir = getJobsDir();
        const testFile = path.join(jobsDir, `.write_test_${Date.now()}`);
        fs.writeFileSync(testFile, 'test', 'utf-8');
        fs.unlinkSync(testFile);
        checks.push({
          name: 'Job storage permissions',
          passed: true,
          message: `Job directory is writable (${jobsDir})`
        });
      } catch (err) {
        checks.push({
          name: 'Job storage permissions',
          passed: false,
          message: `Job directory is not writable: ${(err as Error).message}`
        });
      }

      // 4. EPUB Builder Temp Directory Check
      try {
        const tempDir = getProductTempDir();
        if (!fs.existsSync(tempDir)) {
          fs.mkdirSync(tempDir, { recursive: true });
        }
        const testEpubFile = path.join(tempDir, `.epub_test_${Date.now()}`);
        fs.writeFileSync(testEpubFile, 'test', 'utf-8');
        fs.unlinkSync(testEpubFile);
        checks.push({
          name: 'EPUB temp permissions',
          passed: true,
          message: `EPUB temporary directory is writable (${tempDir})`
        });
      } catch (err) {
        checks.push({
          name: 'EPUB temp permissions',
          passed: false,
          message: `EPUB temporary directory is not writable: ${(err as Error).message}`
        });
      }

      // 5. Recent Job Status
      const recent = listRecentJobs(1);
      if (recent.length > 0) {
        const lastJob = recent[0];
        checks.push({
          name: 'Latest job status',
          passed: lastJob.status !== 'failed',
          message: `Latest job [${lastJob.jobId}] status: ${lastJob.status} (${lastJob.updatedAt})`
        });
      } else {
        checks.push({
          name: 'Latest job status',
          passed: true,
          message: 'No job history recorded'
        });
      }

      const allPassed = checks.every(c => c.passed);
      const output: MachineOutput<{ checks: DoctorCheckItem[] }> = {
        ok: allPassed,
        status: allPassed ? 'validated' : 'failed',
        message: allPassed ? 'All diagnostic checks passed' : 'One or more diagnostic checks failed',
        data: { checks }
      };

      if (isJson) {
        console.log(JSON.stringify(output, null, 2));
      } else {
        logger.info('Kindle for Agents diagnostics:');
        checks.forEach(c => {
          const symbol = c.passed ? 'PASS' : 'FAIL';
          logger.info(`  [${symbol}] ${c.name}: ${c.message}`);
        });
      }

      if (!allPassed) {
        process.exitCode = 1;
        return;
      }
    });
}
