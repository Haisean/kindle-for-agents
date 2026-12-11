import { Command } from 'commander';
import { loadConfig, saveConfig } from '../../core/config';
import { hasCompleteCredentials, loadCredentials } from '../../core/credentials';
import { getJob, listRecentJobs, updateJobStatus } from '../../core/tracker';
import { logger } from '../../core/logger';
import { ExitCodes, KindleErrorCode, MachineOutput } from '../../types';

export function registerConfirmCommand(program: Command): void {
  program
    .command('confirm [jobId]')
    .description('确认 Kindle 设备端已经收到文档')
    .option('--json', '以机器可读的 JSON 格式输出结果')
    .option('--debug', '开启调试模式输出详细脱敏日志')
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
              ? `未找到可确认的任务：${jobId}`
              : '没有等待设备确认的投递任务'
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
              ? `任务 ${target.jobId} 已经确认过设备收书，无需重复确认`
              : `任务 ${target.jobId} 当前状态为 ${target.status}（尚未被邮件服务商接收），不能标记为设备已收到`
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
              message: '本机尚未保存有效的发送配置或凭据，请先重新完成 kindle setup 测试投递后再确认'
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
        '用户已确认 Kindle 设备端收到文档',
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
          ? 'Kindle 测试书已确认收到，投送能力部署完成；此后可由任意本机 Agent 直接调用 kindle send'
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
    logger.info(`✅ ${result.message}`);
    logger.info(`  Job ID: ${result.jobId}`);
    logger.info(`  当前状态: ${result.status}`);
  } else {
    logger.error(`❌ ${result.error?.message}`);
  }
}
