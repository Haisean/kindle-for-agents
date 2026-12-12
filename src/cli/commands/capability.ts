import { Command } from 'commander';
import { getCapabilityStatus } from '../../core/capability';
import { logger } from '../../core/logger';

export function registerCapabilityCommand(program: Command): void {
  program
    .command('capability')
    .description('Check whether the local Kindle delivery capability is ready')
    .option('--json', 'Output machine-readable JSON')
    .option('--debug', 'Enable verbose redacted debug logs')
    .action((_options: { json?: boolean; debug?: boolean }, cmd: Command) => {
      const globalOpts = cmd.optsWithGlobals<{ json?: boolean; debug?: boolean }>();
      const isJson = Boolean(globalOpts.json || program.opts().json);
      const isDebug = Boolean(globalOpts.debug || program.opts().debug);
      logger.setJsonMode(isJson);
      logger.setDebug(isDebug);

      const status = getCapabilityStatus();

      if (isJson) {
        console.log(JSON.stringify({ ok: true, data: status }, null, 2));
        return;
      }

      logger.info(`Kindle delivery capability: ${status.state}`);
      logger.info(`  Ready: ${status.ready ? 'yes' : 'no'}`);
      logger.info(`  Credentials available: ${status.credentialsAvailable ? 'yes' : 'no'}`);
      logger.info(`  Device verified: ${status.deviceVerified ? 'yes' : 'no'}`);
      if (status.kindleAddressMasked) logger.info(`  Kindle address: ${status.kindleAddressMasked}`);
      if (status.nextAction) logger.info(`  Next action: ${status.nextAction}`);
    });
}
