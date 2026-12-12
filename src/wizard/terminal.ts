import { spawnSync } from 'child_process';

export interface MacSetupTerminalOptions {
  provider?: 'qq' | 'gmail';
  smtpUser: string;
  kindleEmail: string;
  region?: string;
  smtpHost?: string;
  smtpPort?: number;
}

export function quotePosixShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\"'\"'`)}'`;
}

export function buildMacSetupCommand(options: MacSetupTerminalOptions): string {
  const provider = options.provider || 'qq';
  const args = [
    'kindle',
    'setup',
    '--provider',
    provider,
    '--agent-assisted',
    '--test-send-confirmed',
    '--smtp-user',
    options.smtpUser,
    '--kindle-email',
    options.kindleEmail,
    '--region',
    options.region || 'amazon.com'
  ];

  if (options.smtpHost) {
    args.push('--smtp-host', options.smtpHost);
  }
  if (options.smtpPort) {
    args.push('--smtp-port', String(options.smtpPort));
  }

  return args.map(quotePosixShellArg).join(' ');
}

export function launchMacSetupTerminal(options: MacSetupTerminalOptions): void {
  if (process.platform !== 'darwin') {
    throw new Error('--open-terminal is supported only on macOS');
  }

  const command = buildMacSetupCommand(options);
  const appleScript = [
    'on run argv',
    '  set setupCommand to item 1 of argv',
    '  tell application "Terminal"',
    '    activate',
    '    do script setupCommand',
    '  end tell',
    'end run'
  ].join('\n');

  const result = spawnSync('osascript', ['-e', appleScript, command], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 1024 * 1024
  });

  if (result.status !== 0) {
    throw new Error('Failed to open macOS Terminal for hidden secret input. Never send secrets in chat.');
  }
}
