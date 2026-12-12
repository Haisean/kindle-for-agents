import { Command } from 'commander';
import { loadConfig, saveConfig } from '../../core/config';
import { hasCompleteCredentials, loadCredentials } from '../../core/credentials';
import { getJob, listRecentJobs, updateJobStatus } from '../../core/tracker';
import { logger } from '../../core/logger';
import { ExitCodes, KindleErrorCode, MachineOutput } from '../../types';

export function registerConfirmCommand(program: Command): void {
  program
    .command('confirm [jobId]')
    .description('Record device-side receipt for a delivered document')
    .option('--json', 'Output machine-readable JSON')
    .option('--debug', 'Enable verbose redacted debug logs')
    .action(async (jobId: string | undefined, _options: { json?: boolean; debug?: boolean }, cmd: Command) => {
      const globalOpts = cmd.optsWithGlobals<{ json?: boolean; debug?: boolean }>();
      const isJson = Boolean(globalOpts.json || program.opts().json);
      const isDebug = Boolean(globalOpts.debug || program.opts().debug);
      logger.setJsonMode(isJson);
      logger.setDebug(isDebug);

      const target = jobId
        ? getJob(jobId)
        : listRecentJobs(20).find(job =>
            !job.verified
            && (job.status === 'provider_accepted' || job.status === 'amazon_accepted')
          );

      if (!target) {
        const error: MachineOutput = {
          ok: false,
          status: 'failed',
          error: {
            code: KindleErrorCode.INVALID_PARAMS,
            message: jobId
              ? `No confirmable job found for ID: ${jobId}`
              : 'No delivery job is awaiting device confirmation'
          }
        };
        outputResult(error, isJson);
        process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
        return;
      }

      if (target.status !== 'provider_accepted' && target.status !== 'amazon_accepted') {
        const error: MachineOutput = {
          ok: false,
          jobId: target.jobId,
          status: target.status,
          error: {
            code: KindleErrorCode.INVALID_PARAMS,
            message: target.status === 'device_confirmed'
              ? `Job ${target.jobId} is already confirmed on device`
              : `Job ${target.jobId} has status ${target.status} (not accepted by the mail provider) and cannot be confirmed on device`
          }
        };
        outputResult(error, isJson);
        process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
        return;
      }

      if (target.kind === 'setup_test') {
        const config = loadConfig();
        const creds = loadCredentials();
        if (!config.connectedAt || !hasCompleteCredentials(creds)) {
          const error: MachineOutput = {
            ok: false,
            jobId: target.jobId,
            status: 'failed',
            error: {
              code: KindleErrorCode.CONFIG_MISSING,
              message: 'Valid local delivery configuration or credentials are missing. Complete a kindle setup test delivery before confirming.'
            }
          };
          outputResult(error, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.CONFIG_MISSING];
          return;
        }
      }

      const confirmedAt = new Date().toISOString();
      const confirmed = updateJobStatus(
        target.jobId,
        'device_confirmed',
        'Document receipt confirmed on Kindle device',
        { verified: true }
      );
      if (target.kind === 'setup_test') {
        saveConfig({
          lastVerifiedAt: confirmedAt,
          capabilityState: 'ready',
          deviceVerified: true
        });
      } else {
        saveConfig({ lastVerifiedAt: confirmedAt });
      }

      const output: MachineOutput = {
        ok: true,
        jobId: confirmed.jobId,
        status: confirmed.status,
        verified: confirmed.verified,
        message: target.kind === 'setup_test'
          ? 'Setup test book confirmed on Kindle. Capability is ready for routine kindle send invocations.'
          : confirmed.message
      };
      outputResult(output, isJson);
    });
}

function outputResult(result: MachineOutput, isJson: boolean) {
  if (isJson) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (result.ok) {
    logger.info(result.message || 'Confirmed');
    logger.info(`  Job ID: ${result.jobId}`);
    logger.info(`  Status: ${result.status}`);
  } else {
    logger.error(result.error?.message || 'Confirmation failed');
  }
}
