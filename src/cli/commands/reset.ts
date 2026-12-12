import readline from 'readline';
import { Command } from 'commander';
import { clearConfig, getConfigPath } from '../../core/config';
import {
  clearCredentials,
  getCredentialsPath,
  getCredentialStorageDescription
} from '../../core/credentials';
import { clearJobs, getJobsDir } from '../../core/tracker';
import { logger } from '../../core/logger';
import { ExitCodes, KindleErrorCode, MachineOutput } from '../../types';

export function registerResetCommand(program: Command): void {
  program
    .command('reset')
    .description('Remove local Kindle for Agents configuration, credentials, and job history')
    .option('--yes', 'Confirm reset without an interactive prompt', false)
    .option('--json', 'Output machine-readable JSON')
    .option('--debug', 'Enable verbose redacted debug logs')
    .action(async (options: { yes?: boolean; json?: boolean; debug?: boolean }, cmd: Command) => {
      const globalOpts = cmd.optsWithGlobals<{ json?: boolean; debug?: boolean }>();
      const isJson = Boolean(globalOpts.json || program.opts().json);
      const isDebug = Boolean(globalOpts.debug || program.opts().debug);
      logger.setJsonMode(isJson);
      logger.setDebug(isDebug);

      let confirmed = !!options.yes;
      if (!confirmed && !isJson) {
        logger.info('The following local data will be removed:');
        logger.info(`  Config: ${getConfigPath()}`);
        logger.info(`  Credential metadata: ${getCredentialsPath()}`);
        logger.info(`  Credential store: ${getCredentialStorageDescription()}`);
        logger.info(`  Job history: ${getJobsDir()}`);
        logger.info('Source files are not modified, and remote provider passwords or authorization codes are not revoked.');
        confirmed = (await askQuestion('Type RESET to confirm removal, or anything else to cancel: ')) === 'RESET';
      }

      if (!confirmed) {
        const cancelled: MachineOutput = {
          ok: false,
          error: {
            code: KindleErrorCode.INVALID_PARAMS,
            message: 'Reset cancelled. Local data was not modified.'
          }
        };
        outputResult(cancelled, isJson);
        process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
        return;
      }

      clearCredentials();
      clearConfig();
      const clearedJobs = clearJobs();

      outputResult({
        ok: true,
        message: `Local Kindle for Agents state cleared (${clearedJobs} job record(s) removed).`
      }, isJson);
    });
}

function askQuestion(query: string): Promise<string> {
  return new Promise(resolve => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    rl.question(query, answer => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function outputResult(result: MachineOutput, isJson: boolean) {
  if (isJson) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (result.ok) {
    logger.info(result.message || 'Reset complete.');
  } else {
    logger.error(result.error?.message || 'Reset failed.');
  }
}
