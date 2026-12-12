#!/usr/bin/env node
import { Command } from 'commander';
import { registerConnectCommand } from './commands/connect';
import { registerSendCommand } from './commands/send';
import { registerStatusCommand } from './commands/status';
import { registerDoctorCommand } from './commands/doctor';
import { registerConfirmCommand } from './commands/confirm';
import { registerResetCommand } from './commands/reset';
import { registerCapabilityCommand } from './commands/capability';
import { registerSkillsCommand } from './commands/skills';
import packageJson from '../../package.json';

export function createProgram(): Command {
  const program = new Command();

  program
    .name('kindle')
    .description('Kindle for Agents - Local-first Kindle delivery capability for AI agents')
    .version(packageJson.version)
    .option('--json', 'Output machine-readable JSON')
    .option('--debug', 'Enable verbose redacted debug logs');

  registerConnectCommand(program);
  registerSendCommand(program);
  registerStatusCommand(program);
  registerDoctorCommand(program);
  registerConfirmCommand(program);
  registerResetCommand(program);
  registerCapabilityCommand(program);
  registerSkillsCommand(program);

  return program;
}

if (require.main === module) {
  createProgram().parse(process.argv);
}
