import path from 'path';
import fs from 'fs';
import { Command } from 'commander';
import { loadConfig } from '../../core/config';
import { loadCredentials } from '../../core/credentials';
import { createJob, updateJobStatus } from '../../core/tracker';
import { parseInputFile } from '../../converter/parser';
import { buildEpub } from '../../converter/epub-builder';
import { validateEpub } from '../../converter/validator';
import { createTransport } from '../../transport';
import { logger } from '../../core/logger';
import { getProductTempDir } from '../../core/paths';
import { ExitCodes, KindleErrorCode, MachineOutput } from '../../types';
import { getCapabilityStatus } from '../../core/capability';

export function registerSendCommand(program: Command) {
  program
    .command('send <file>')
    .description('Convert, validate, and deliver a local document to Kindle')
    .option('--title <title>', 'Override document title')
    .option('--author <author>', 'Override document author')
    .option('--cover <path>', 'Cover image file path')
    .option('--keep-epub', 'Retain the generated temporary EPUB file', false)
    .option('--dry-run', 'Parse, convert, and validate EPUB without sending', false)
    .option('--timeout <seconds>', 'Delivery timeout in seconds', '60')
    .option('--json', 'Output machine-readable JSON')
    .option('--debug', 'Enable verbose redacted debug logs')
    .action(async (filePath: string, options: {
      title?: string;
      author?: string;
      cover?: string;
      keepEpub?: boolean;
      dryRun?: boolean;
      timeout?: string;
      json?: boolean;
      debug?: boolean;
    }, cmd: Command) => {
      const globalOpts = cmd.optsWithGlobals<{ json?: boolean; debug?: boolean }>();
      const isJson = Boolean(globalOpts.json || program.opts().json);
      const isDebug = Boolean(globalOpts.debug || program.opts().debug);
      logger.setJsonMode(isJson);
      logger.setDebug(isDebug);

      const absoluteInputPath = path.resolve(process.cwd(), filePath);
      const job = createJob(
        absoluteInputPath,
        options.title,
        options.author,
        options.dryRun ? 'dry_run' : 'delivery'
      );

      try {
        if (!fs.existsSync(absoluteInputPath)) {
          const errOutput: MachineOutput = {
            ok: false,
            jobId: job.jobId,
            input: absoluteInputPath,
            status: 'failed',
            error: {
              code: KindleErrorCode.INVALID_PARAMS,
              message: `Input file not found: ${absoluteInputPath}`
            }
          };
          updateJobStatus(job.jobId, 'failed', errOutput.error!.message, { error: errOutput.error });
          outputResult(errOutput, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
          return;
        }

        const config = loadConfig();
        const creds = loadCredentials();
        const capability = getCapabilityStatus();

        if (!options.dryRun && !capability.ready) {
          const errOutput: MachineOutput = {
            ok: false,
            jobId: job.jobId,
            input: absoluteInputPath,
            status: 'failed',
            error: {
              code: KindleErrorCode.CONFIG_MISSING,
              message: `Kindle delivery capability is not ready (${capability.state}). ${capability.nextAction || 'Run kindle setup first.'}`
            }
          };
          updateJobStatus(job.jobId, 'failed', errOutput.error!.message, { error: errOutput.error });
          outputResult(errOutput, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.CONFIG_MISSING];
          return;
        }

        const author = options.author || config.defaultAuthor;
        const lang = config.language || 'en';

        // 1. Parsing Input Document
        const doc = await parseInputFile(absoluteInputPath, {
          title: options.title,
          author,
          coverPath: options.cover,
          language: lang
        });

        // 2. Generating EPUB
        let targetEpubPath = absoluteInputPath;
        if (!doc.isEpubPassthrough) {
          const tempDir = getProductTempDir();
          if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
          }
          const ext = path.extname(absoluteInputPath);
          const baseName = path.basename(absoluteInputPath, ext);
          targetEpubPath = path.join(tempDir, `${baseName}_${job.jobId}.epub`);

          await buildEpub(doc, targetEpubPath);
          updateJobStatus(job.jobId, 'converted', 'EPUB conversion succeeded', { outputPath: targetEpubPath });
        }

        // 3. Validating EPUB
        const valResult = await validateEpub(targetEpubPath);
        if (!valResult.valid) {
          const firstError = valResult.issues.find(i => i.severity === 'error')?.message || 'Invalid EPUB structure';
          const errOutput: MachineOutput = {
            ok: false,
            jobId: job.jobId,
            input: absoluteInputPath,
            output: targetEpubPath,
            status: 'failed',
            error: {
              code: KindleErrorCode.EPUB_INVALID,
              message: `EPUB validation failed: ${firstError}`
            }
          };
          updateJobStatus(job.jobId, 'failed', errOutput.error!.message, { error: errOutput.error });
          outputResult(errOutput, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.EPUB_INVALID];
          return;
        }

        updateJobStatus(job.jobId, 'validated', 'EPUB structure validation passed', { outputPath: targetEpubPath });

        // If dry-run, stop after validation
        if (options.dryRun) {
          let retainedOutput: string | undefined = targetEpubPath;
          if (!options.keepEpub && !doc.isEpubPassthrough && fs.existsSync(targetEpubPath)) {
            fs.unlinkSync(targetEpubPath);
            retainedOutput = undefined;
            updateJobStatus(job.jobId, 'validated', 'EPUB validation passed; temporary EPUB removed', {
              outputPath: null
            });
          }

          const successOutput: MachineOutput = {
            ok: true,
            jobId: job.jobId,
            input: absoluteInputPath,
            output: retainedOutput,
            status: 'validated',
            verified: false,
            message: '[Dry-run] Conversion and EPUB validation succeeded; no message was sent.'
          };
          outputResult(successOutput, isJson);
          return;
        }

        // 4. Executing Delivery Transport
        updateJobStatus(job.jobId, 'submitted', 'Submitting document to Send-to-Kindle via mail transport...');
        const transport = createTransport(creds!);

        const deliveryRes = await transport.send({
          to: creds!.kindleEmail!,
          subject: doc.title,
          text: `Delivered via Kindle for Agents (${doc.title})`,
          attachments: [
            {
              filename: `${doc.title}.epub`,
              path: targetEpubPath
            }
          ]
        });

        if (!deliveryRes.success) {
          const errOutput: MachineOutput = {
            ok: false,
            jobId: job.jobId,
            input: absoluteInputPath,
            output: targetEpubPath,
            status: 'failed',
            error: {
              code: KindleErrorCode.DELIVERY_FAILED,
              message: `Delivery failed: ${deliveryRes.error}`
            }
          };
          updateJobStatus(job.jobId, 'failed', errOutput.error!.message, { error: errOutput.error });
          outputResult(errOutput, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.DELIVERY_FAILED];
          return;
        }

        updateJobStatus(job.jobId, 'provider_accepted', 'Accepted by mail provider; Amazon and device receipt are pending');

        let retainedOutput: string | undefined = targetEpubPath;
        if (!options.keepEpub && !doc.isEpubPassthrough && fs.existsSync(targetEpubPath)) {
          fs.unlinkSync(targetEpubPath);
          retainedOutput = undefined;
          updateJobStatus(job.jobId, 'provider_accepted', 'Accepted by mail provider; temporary EPUB removed; device receipt is pending', {
            outputPath: null
          });
        }

        const successOutput: MachineOutput = {
          ok: true,
          jobId: job.jobId,
          input: absoluteInputPath,
          output: retainedOutput,
          status: 'provider_accepted',
          verified: false,
          message: 'Submitted to the mail provider. Confirm receipt on your Kindle device or Kindle app.'
        };

        outputResult(successOutput, isJson);

      } catch (error) {
        const message = (error as Error).message;
        const errOutput: MachineOutput = {
          ok: false,
          jobId: job.jobId,
          input: absoluteInputPath,
          status: 'failed',
          error: {
            code: KindleErrorCode.CONVERSION_FAILED,
            message
          }
        };
        updateJobStatus(job.jobId, 'failed', message, { error: errOutput.error });
        outputResult(errOutput, isJson);
        process.exitCode = ExitCodes[KindleErrorCode.CONVERSION_FAILED];
        return;
      }
    });
}

function outputResult(result: MachineOutput, isJson: boolean) {
  if (isJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (result.ok) {
      logger.info(`[OK] ${result.message}`);
      logger.info(`  Job ID: ${result.jobId}`);
      if (result.output) logger.info(`  EPUB: ${result.output}`);
      logger.info(`  Status: ${result.status}`);
    } else {
      logger.error(`[ERROR] (${result.error?.code}): ${result.error?.message}`);
      logger.error(`  Job ID: ${result.jobId}`);
      logger.error(`  Status: ${result.status}`);
    }
  }
}
