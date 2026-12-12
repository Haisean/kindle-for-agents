import path from 'path';
import fs from 'fs';
import readline from 'readline';
import { Writable } from 'stream';
import { Command } from 'commander';
import { saveConfig } from '../../core/config';
import {
  saveCredentials,
  CredentialStore,
  getCredentialStorageDescription,
  ensureCredentialStorageSupported
} from '../../core/credentials';
import { logger, maskEmail } from '../../core/logger';
import { getProductTempDir } from '../../core/paths';
import { openInSystemBrowser } from '../../wizard/external-browser';
import { launchMacSetupTerminal } from '../../wizard/terminal';
import { createTransport } from '../../transport';
import { createJob, updateJobStatus } from '../../core/tracker';
import { buildEpub } from '../../converter/epub-builder';
import { validateEpub } from '../../converter/validator';
import { MachineOutput, ExitCodes, KindleErrorCode, MailProvider } from '../../types';
import {
  AMAZON_REGION,
  getAmazonSettingsUrl,
  UnsupportedAmazonRegionError
} from '../../core/amazon';
import {
  getProviderAdapter,
  normalizeProviderName
} from '../../providers';

export function registerConnectCommand(program: Command) {
  program
    .command('connect')
    .alias('setup')
    .description('Configure Kindle receiving address, SMTP delivery channel, and test delivery')
    .option('--region <region>', 'Amazon Kindle marketplace domain', AMAZON_REGION)
    .option('--provider <provider>', 'Guided mail provider setup (qq, gmail)')
    .option('--smtp-host <host>', 'SMTP server host (e.g., smtp.gmail.com, smtp.qq.com)')
    .option('--smtp-port <port>', 'SMTP server port (e.g., 465, 587)')
    .option('--smtp-user <user>', 'Sender email address (e.g., user@gmail.com, user@qq.com)')
    .option('--kindle-email <email>', 'Kindle receiving email address (e.g., username@kindle.com)')
    .option('--browser', 'Open Amazon Send-to-Kindle settings in the system browser', false)
    .option('--agent-assisted', 'Indicate that browser navigation and settings verification were completed by an agent', false)
    .option('--test-send-confirmed', 'Indicate that the user explicitly approved test delivery in agent chat', false)
    .option('--open-terminal', 'macOS: open a visible Terminal window for hidden secret input', false)
    .option('--json', 'Output machine-readable JSON')
    .option('--debug', 'Enable verbose redacted debug logs')
    .action(async (options: {
      region?: string;
      provider?: string;
      smtpHost?: string;
      smtpPort?: string;
      smtpUser?: string;
      kindleEmail?: string;
      agentAssisted?: boolean;
      testSendConfirmed?: boolean;
      browser?: boolean;
      openTerminal?: boolean;
      json?: boolean;
      debug?: boolean;
    }, cmd: Command) => {
      const globalOpts = cmd.optsWithGlobals<{ json?: boolean; debug?: boolean }>();
      const isJson = Boolean(globalOpts.json || program.opts().json);
      const isDebug = Boolean(globalOpts.debug || program.opts().debug);
      logger.setJsonMode(isJson);
      logger.setDebug(isDebug);

      const askQuestion = (query: string): Promise<string> => {
        return new Promise((resolve, reject) => {
          let settled = false;
          const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout
          });
          rl.on('close', () => {
            if (!settled) {
              settled = true;
              reject(new Error('Interactive input closed (no TTY stdin available). Re-run kindle setup in a visible local interactive terminal.'));
            }
          });
          rl.question(query, answer => {
            if (!settled) {
              settled = true;
              rl.close();
              resolve(answer.trim());
            }
          });
        });
      };

      const askSecret = (query: string): Promise<string> => {
        return new Promise((resolve, reject) => {
          let settled = false;
          let muted = false;
          const hiddenOutput = new Writable({
            write(chunk, _encoding, callback) {
              if (!muted) {
                process.stdout.write(chunk);
              }
              callback();
            }
          });
          const rl = readline.createInterface({
            input: process.stdin,
            output: hiddenOutput,
            terminal: true
          });
          rl.on('close', () => {
            if (!settled) {
              settled = true;
              muted = false;
              reject(new Error('Hidden secret input closed (no TTY stdin available). Re-run kindle setup in a visible local interactive terminal.'));
            }
          });
          process.stdout.write(query);
          muted = true;
          rl.question('', answer => {
            if (!settled) {
              settled = true;
              muted = false;
              rl.close();
              process.stdout.write('\n');
              resolve(answer.trim());
            }
          });
        });
      };

      let testEpubPath: string | undefined;

      try {
        const provider = normalizeProviderName(options.provider);
        const providerAdapter = provider ? getProviderAdapter(provider) : undefined;

        if (options.openTerminal) {
          if (
            !options.agentAssisted
            || !options.testSendConfirmed
            || !providerAdapter
            || !providerAdapter.supportsOpenTerminal
            || !options.smtpUser
            || !options.kindleEmail
          ) {
            throw new Error(
              '--open-terminal requires a terminal-secret --provider (qq or gmail), --agent-assisted, --test-send-confirmed, --smtp-user, and --kindle-email'
            );
          }
          launchMacSetupTerminal({
            provider: providerAdapter.id as 'qq' | 'gmail',
            smtpUser: options.smtpUser,
            kindleEmail: options.kindleEmail,
            region: options.region,
            smtpHost: options.smtpHost,
            smtpPort: options.smtpPort ? parseInt(options.smtpPort, 10) : undefined
          });
          outputResult({
            ok: true,
            message: 'Opened macOS Terminal for hidden secret entry. Paste the authorization code or App Password only in that window, never in chat.'
          }, isJson);
          return;
        }

        ensureCredentialStorageSupported();
        const amazonRegion = (options.region || AMAZON_REGION).toLowerCase();
        const amazonSettingsUrl = getAmazonSettingsUrl(amazonRegion);

        if (options.testSendConfirmed && !options.agentAssisted) {
          throw new Error('--test-send-confirmed requires --agent-assisted');
        }
        const requiresSecretTerminal = !providerAdapter || providerAdapter.supportsOpenTerminal;
        if (
          process.platform === 'darwin'
          && options.agentAssisted
          && requiresSecretTerminal
          && !process.stdin.isTTY
        ) {
          throw new Error(
            'macOS agent-assisted setup requires a visible interactive terminal. Re-run with --open-terminal; never request or send secrets in chat.'
          );
        }

        // Option 1: Open Amazon Settings in System Default Browser
        if (options.browser) {
          logger.info('Opening Amazon Send-to-Kindle settings in the default browser.');
          logger.info(`  URL: ${amazonSettingsUrl}`);
          logger.info('  On "Manage Your Content and Devices", open "Preferences" -> "Personal Document Settings" to inspect the Kindle address and "Approved Personal Document E-mail List".');
          openInSystemBrowser(amazonSettingsUrl);
        }

        // Collect Credentials interactively if missing from flags
        let kindleEmail = options.kindleEmail || process.env.KINDLE_BRIDGE_KINDLE_EMAIL;
        let smtpHost = options.smtpHost;
        let smtpPort = options.smtpPort ? parseInt(options.smtpPort, 10) : undefined;
        let smtpUser = options.smtpUser || process.env.KINDLE_BRIDGE_SMTP_USER;
        let smtpPass: string | undefined;
        let resolvedTransport: 'smtp' | 'user-oauth' = 'smtp';
        let resolvedProvider: MailProvider | undefined = provider;
        let senderDisplay: string | undefined;
        let channelSummary: string | undefined;
        let creds: CredentialStore | undefined;

        if (providerAdapter && !isJson) {
          const setupRes = await providerAdapter.runSetup({
            io: { askQuestion, askSecret },
            isJson,
            agentAssisted: Boolean(options.agentAssisted),
            testSendConfirmed: Boolean(options.testSendConfirmed),
            amazonRegion,
            amazonSettingsUrl,
            smtpUser,
            smtpHost,
            smtpPort,
            kindleEmail
          });

          if (setupRes.cancelled) {
            const cancelledOutput: MachineOutput = {
              ok: false,
              status: 'failed',
              error: {
                code: KindleErrorCode.INVALID_PARAMS,
                message: setupRes.cancelMessage || 'Setup cancelled. No credentials were saved and no email was sent.'
              }
            };
            outputResult(cancelledOutput, isJson);
            process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
            return;
          }

          resolvedTransport = setupRes.transport;
          resolvedProvider = setupRes.provider;
          senderDisplay = setupRes.senderDisplay;
          channelSummary = setupRes.channelSummary;
          kindleEmail = setupRes.kindleEmail;
          creds = setupRes.credentials;
        } else if (!isJson && (!kindleEmail || !smtpUser || !smtpPass)) {
          logger.info('\nEnter Kindle and SMTP configuration:');
          if (!kindleEmail) {
            kindleEmail = await askQuestion('1. Kindle receiving email (e.g., username@kindle.com): ');
          }
          if (!smtpUser) {
            smtpUser = await askQuestion('2. Sender email address (e.g., user@gmail.com / user@qq.com): ');
          }
          if (
            !smtpHost
            && (
              smtpUser.toLowerCase().includes('@outlook.com')
              || smtpUser.toLowerCase().includes('@hotmail.com')
              || smtpUser.toLowerCase().includes('@live.com')
              || smtpUser.toLowerCase().includes('@msn.com')
            )
          ) {
            throw new Error(
              'Personal Outlook / Hotmail accounts no longer support basic SMTP password authentication. Use Gmail (--provider gmail) or QQ Mail (--provider qq) instead.'
            );
          }
          if (!smtpPass) {
            smtpPass = await askSecret('3. Sender SMTP password / App Password / authorization code (input hidden): ');
          }
          if (!smtpHost) {
            if (smtpUser.toLowerCase().includes('@qq.com')) {
              smtpHost = 'smtp.qq.com';
              smtpPort = smtpPort || 465;
            } else if (smtpUser.toLowerCase().includes('@163.com')) {
              smtpHost = 'smtp.163.com';
              smtpPort = smtpPort || 465;
            } else if (
              smtpUser.toLowerCase().includes('@gmail.com')
              || smtpUser.toLowerCase().includes('@googlemail.com')
            ) {
              smtpHost = 'smtp.gmail.com';
              smtpPort = smtpPort || 465;
            } else {
              smtpHost = await askQuestion('4. SMTP server host (e.g., smtp.example.com): ');
            }
          }
        }

        if (!creds) {
          const finalPort = smtpPort || 587;
          if (!kindleEmail || !smtpUser || !smtpPass || !smtpHost) {
            const errOutput: MachineOutput = {
              ok: false,
              status: 'failed',
              error: {
                code: KindleErrorCode.INVALID_PARAMS,
                message: 'Missing required connection parameters (Kindle email, sender email, SMTP host, or secret).'
              }
            };
            outputResult(errOutput, isJson);
            process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
            return;
          }

          creds = {
            transport: 'smtp',
            provider: resolvedProvider,
            smtpHost,
            smtpPort: finalPort,
            smtpUser,
            smtpPass,
            kindleEmail
          };
          senderDisplay = smtpUser;
          channelSummary = `${smtpHost}:${finalPort}`;
        }

        if (!kindleEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(kindleEmail.trim())) {
          const errOutput: MachineOutput = {
            ok: false,
            status: 'failed',
            error: {
              code: KindleErrorCode.INVALID_PARAMS,
              message: 'Invalid or missing Kindle receiving email address (expected format: username@kindle.com).'
            }
          };
          outputResult(errOutput, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
          return;
        }

        if (isJson && !options.testSendConfirmed) {
          const errOutput: MachineOutput = {
            ok: false,
            status: 'failed',
            error: {
              code: KindleErrorCode.INVALID_PARAMS,
              message: 'JSON mode requires explicit --agent-assisted --test-send-confirmed after obtaining user approval.'
            }
          };
          outputResult(errOutput, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
          return;
        }

        if (!isJson) {
          logger.info('\nPre-send summary:');
          logger.info(`  Kindle address: ${maskEmail(kindleEmail)}`);
          logger.info(`  Sender address: ${maskEmail(senderDisplay || creds.smtpUser || '')}`);
          logger.info(`  Channel: ${channelSummary || `${creds.smtpHost}:${creds.smtpPort}`}`);
          logger.info('  Ensure the sender address is listed under Amazon "Approved Personal Document E-mail List".');
          const confirmation = options.testSendConfirmed
            ? 'yes'
            : (await askQuestion('Send a test EPUB now? Type yes to continue, or anything else to cancel: ')).toLowerCase();
          if (confirmation !== 'yes') {
            const cancelledOutput: MachineOutput = {
              ok: false,
              status: 'failed',
              error: {
                code: KindleErrorCode.INVALID_PARAMS,
                message: 'Test send cancelled. No credentials were saved and no email was sent.'
              }
            };
            outputResult(cancelledOutput, false);
            process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
            return;
          }
        }

        // Test Delivery Process with Sample Test EPUB
        logger.info('\nBuilding and submitting connectivity test EPUB...');
        const tempDir = getProductTempDir();
        if (!fs.existsSync(tempDir)) {
          fs.mkdirSync(tempDir, { recursive: true });
        }
        testEpubPath = path.join(tempDir, `test_connection_${Date.now()}.epub`);

        const testDoc = {
          title: 'Kindle for Agents Connection Test',
          author: 'Kindle for Agents Team',
          language: 'en',
          chapters: [
            {
              id: 'test_chap_1',
              title: 'Connection Test',
              htmlContent: '<p>Local setup and email delivery for Kindle for Agents succeeded. Confirm receipt of this book in the CLI to mark the capability ready.</p>'
            }
          ]
        };

        await buildEpub(testDoc, testEpubPath);
        const valRes = await validateEpub(testEpubPath);

        if (!valRes.valid) {
          throw new Error('Generated test EPUB failed structural validation.');
        }

        const job = createJob(testEpubPath, testDoc.title, testDoc.author, 'setup_test');
        const transport = createTransport(creds);

        const deliveryRes = await transport.send({
          to: kindleEmail,
          subject: testDoc.title,
          text: 'Kindle for Agents connection test document.',
          attachments: [
            {
              filename: `${testDoc.title}.epub`,
              path: testEpubPath
            }
          ]
        });

        if (!deliveryRes.success) {
          updateJobStatus(job.jobId, 'failed', deliveryRes.error || 'Test delivery failed', {
            error: {
              code: KindleErrorCode.DELIVERY_FAILED,
              message: deliveryRes.error || 'Test delivery failed'
            }
          });
          const errOutput: MachineOutput = {
            ok: false,
            jobId: job.jobId,
            status: 'failed',
            error: {
              code: KindleErrorCode.DELIVERY_FAILED,
              message: `Connectivity test delivery failed: ${deliveryRes.error}. For TLS or socket failures, check whether your network or proxy blocks SMTP ports 465/587. For authentication errors, verify the App Password or authorization code and Amazon "Approved Personal Document E-mail List".`
            }
          };
          outputResult(errOutput, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.DELIVERY_FAILED];
          return;
        }

        updateJobStatus(job.jobId, 'provider_accepted', 'Test message accepted by mail provider');

        // Only persist credentials after the mail provider has accepted a real test message.
        saveConfig({
          amazonRegion,
          setupVersion: 1,
          provider: resolvedProvider,
          kindleAddressMasked: maskEmail(kindleEmail),
          connectedAt: new Date().toISOString(),
          lastVerifiedAt: null,
          transport: resolvedTransport,
          capabilityState: 'awaiting_device_confirmation',
          deviceVerified: false
        });
        saveCredentials(creds);
        logger.info(`\nCredentials saved via ${getCredentialStorageDescription()}.`);

        const successOutput: MachineOutput = {
          ok: true,
          jobId: job.jobId,
          status: 'provider_accepted',
          verified: false,
          message: `Test delivery was accepted by the mail provider; capability is not yet ready.\nConfirm "${testDoc.title}" appears on your Kindle device or Kindle app, then run: kindle confirm ${job.jobId}`
        };

        outputResult(successOutput, isJson);

      } catch (error) {
        const message = (error as Error).message;
        const code = error instanceof UnsupportedAmazonRegionError
          ? KindleErrorCode.INVALID_PARAMS
          : KindleErrorCode.UNKNOWN;
        const errOutput: MachineOutput = {
          ok: false,
          status: 'failed',
          error: {
            code,
            message
          }
        };
        outputResult(errOutput, isJson);
        process.exitCode = ExitCodes[code];
      } finally {
        if (testEpubPath && fs.existsSync(testEpubPath)) {
          fs.unlinkSync(testEpubPath);
        }
      }
    });
}

function outputResult(result: MachineOutput, isJson: boolean) {
  if (isJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (result.ok) {
      logger.info(`\n[OK] ${result.message}`);
      if (result.jobId) logger.info(`  Job ID: ${result.jobId}`);
      if (result.status) logger.info(`  Status: ${result.status}`);
      if (result.status === 'provider_accepted') {
        logger.info('  Stage: awaiting Kindle device confirmation; capability is not ready until confirmed.');
      }
    } else {
      logger.error(`\n[FAILED] (${result.error?.code}): ${result.error?.message}`);
    }
  }
}
