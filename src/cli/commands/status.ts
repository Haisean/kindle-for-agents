import { Command } from 'commander';
import { getJob, listRecentJobs } from '../../core/tracker';
import { logger } from '../../core/logger';
import { ExitCodes, KindleErrorCode, MachineOutput } from '../../types';

export function registerStatusCommand(program: Command): void {
  program
    .command('status [jobId]')
    .alias('jobs')
    .description('Inspect a delivery job or list recent jobs')
    .option('--json', 'Output machine-readable JSON')
    .option('--debug', 'Enable verbose redacted debug logs')
    .action(async (jobId: string | undefined, _options: { json?: boolean; debug?: boolean }, cmd: Command) => {
      const globalOpts = cmd.optsWithGlobals<{ json?: boolean; debug?: boolean }>();
      const isJson = Boolean(globalOpts.json || program.opts().json);
      const isDebug = Boolean(globalOpts.debug || program.opts().debug);
      logger.setJsonMode(isJson);
      logger.setDebug(isDebug);

      if (jobId) {
        const job = getJob(jobId);
        if (!job) {
          const errOutput: MachineOutput = {
            ok: false,
            jobId,
            status: 'failed',
            error: {
              code: KindleErrorCode.INVALID_PARAMS,
              message: `Job not found: "${jobId}"`
            }
          };
          if (isJson) {
            console.log(JSON.stringify(errOutput, null, 2));
          } else {
            logger.error(errOutput.error!.message);
          }
          process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
          return;
        }

        const output: MachineOutput = {
          ok: job.status !== 'failed',
          jobId: job.jobId,
          input: job.inputPath,
          output: job.outputPath,
          status: job.status,
          verified: job.verified,
          message: job.message,
          error: job.error
        };

        if (isJson) {
          console.log(JSON.stringify(output, null, 2));
        } else {
          logger.info(`Job [${job.jobId}]:`);
          logger.info(`  Input: ${job.inputPath}`);
          logger.info(`  Status: ${job.status}`);
          logger.info(`  Message: ${job.message}`);
          logger.info(`  Created: ${job.createdAt}`);
        }
      } else {
        const jobs = listRecentJobs(10);
        if (isJson) {
          console.log(JSON.stringify({ ok: true, jobs }, null, 2));
        } else {
          logger.info('Recent jobs (latest 10):');
          if (jobs.length === 0) {
            logger.info('  No job history found.');
          } else {
            jobs.forEach(j => {
              logger.info(`  - [${j.jobId}] ${j.status.padEnd(16)} ${j.title || j.inputPath}`);
            });
          }
        }
      }
    });
}
