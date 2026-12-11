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
    .description('配置 Kindle 接收邮箱与 SMTP 发送通道（含测试投递）')
    .option('--region <region>', 'Amazon Kindle 账户站点（默认 amazon.com）', AMAZON_REGION)
    .option('--provider <provider>', '邮箱向导，支持 qq、gmail')
    .option('--smtp-host <host>', 'SMTP 服务器地址 (如 smtp.qq.com, smtp.gmail.com)')
    .option('--smtp-port <port>', 'SMTP 端口 (如 465, 587)')
    .option('--smtp-user <user>', '发件邮箱账号 (如 user@qq.com, user@gmail.com)')
    .option('--kindle-email <email>', 'Kindle 接收邮箱 (如 username@kindle.com)')
    .option('--browser', '启动浏览器协助定位 Amazon Send-to-Kindle 设置', false)
    .option('--agent-assisted', 'Agent 已完成浏览器导航与设置核对', false)
    .option('--test-send-confirmed', '用户已在 Agent 对话中明确同意发送测试书', false)
    .option('--open-terminal', 'macOS：在可见 Terminal 窗口中打开授权码/应用密码安全输入', false)
    .option('--json', '以机器可读的 JSON 格式输出结果')
    .option('--debug', '开启调试模式输出详细脱敏日志')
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
              reject(new Error('交互输入已中断（未检测到可用终端输入），请在可见本地交互式终端中重新运行 kindle setup'));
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
              reject(new Error('隐藏密码输入已中断（未检测到可用终端输入），请在可见本地交互式终端中重新运行 kindle setup'));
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
              '--open-terminal 必须与支持隐藏终端输入的 --provider（qq 或 gmail）、--agent-assisted、--test-send-confirmed、--smtp-user 和 --kindle-email 一起使用'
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
            message: '已打开 macOS Terminal 安全输入窗口。授权码或应用专用密码只能粘贴到该窗口，绝不能发送到聊天。'
          }, isJson);
          return;
        }

        ensureCredentialStorageSupported();
        const amazonRegion = (options.region || AMAZON_REGION).toLowerCase();
        const amazonSettingsUrl = getAmazonSettingsUrl(amazonRegion);

        if (options.testSendConfirmed && !options.agentAssisted) {
          throw new Error('--test-send-confirmed 只能与 --agent-assisted 一起使用');
        }
        const requiresSecretTerminal = !providerAdapter || providerAdapter.supportsOpenTerminal;
        if (
          process.platform === 'darwin'
          && options.agentAssisted
          && requiresSecretTerminal
          && !process.stdin.isTTY
        ) {
          throw new Error(
            'macOS Agent 辅助配置需要可见安全终端。请使用 --open-terminal 重新启动；绝不能在聊天中索要或发送授权码或应用专用密码'
          );
        }

        // Option 1: Open Amazon Settings in System Default Browser
        if (options.browser) {
          logger.info('🌐 已在系统默认浏览器中打开 Amazon Send-to-Kindle 设置页面（可直接复用您已登录的浏览器会话）。');
          logger.info(`   如果浏览器没有自动打开，请访问: ${amazonSettingsUrl}`);
          logger.info('   请在 “Manage Your Content and Devices” 页面点击右侧英文标签 “Preferences”，展开 “Personal Document Settings” 查看 Kindle 接收邮箱并核对 “Approved Personal Document E-mail List”。');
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
                message: setupRes.cancelMessage || '用户取消了连接配置，未保存凭据，也未发送邮件'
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
          logger.info('\n📝 请填写连接与发送配置 (输入后按回车确认):');
          if (!kindleEmail) {
            kindleEmail = await askQuestion('1. 请输入您的 Kindle 接收邮箱 (例如 xxxx@kindle.com): ');
          }
          if (!smtpUser) {
            smtpUser = await askQuestion('2. 请输入您的发件邮箱地址 (例如 user@qq.com / user@gmail.com): ');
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
              '个人 Outlook / Hotmail 邮箱已停用传统 SMTP 密码认证，暂不支持通过 SMTP 授权码绑定；请改用 QQ 邮箱（--provider qq）或 Gmail（--provider gmail）'
            );
          }
          if (!smtpPass) {
            smtpPass = await askSecret('3. 请输入发件邮箱的 SMTP 授权码/应用专用密码（输入内容不会显示）: ');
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
              smtpHost = await askQuestion('4. 请输入 SMTP 服务器地址 (如 smtp.example.com): ');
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
                message: '必需的连接参数缺失 (Kindle 接收邮箱、发件邮箱及 SMTP 授权密码)'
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
              message: 'Kindle 接收邮箱格式无效或缺失（例如 username@kindle.com）'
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
              message: 'JSON 模式下发送测试书必须显式传入 --agent-assisted --test-send-confirmed，请先取得用户同意'
            }
          };
          outputResult(errOutput, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
          return;
        }

        if (!isJson) {
          logger.info('\n发送前确认：');
          logger.info(`  Kindle 接收邮箱: ${maskEmail(kindleEmail)}`);
          logger.info(`  发件邮箱: ${maskEmail(senderDisplay || creds.smtpUser || '')}`);
          logger.info(`  发送通道: ${channelSummary || `${creds.smtpHost}:${creds.smtpPort}`}`);
          logger.info('  请确认发件邮箱已加入 Amazon “Approved Personal Document E-mail List”（已认可的个人文档发件人列表）。');
          const confirmation = options.testSendConfirmed
            ? 'yes'
            : (await askQuestion('确认现在发送一本测试书？请输入 yes 继续，其他内容取消: ')).toLowerCase();
          if (confirmation !== 'yes') {
            const cancelledOutput: MachineOutput = {
              ok: false,
              status: 'failed',
              error: {
                code: KindleErrorCode.INVALID_PARAMS,
                message: '用户取消了测试发送，未保存凭据，也未发送邮件'
              }
            };
            outputResult(cancelledOutput, false);
            process.exitCode = ExitCodes[KindleErrorCode.INVALID_PARAMS];
            return;
          }
        }

        // Test Delivery Process with Sample Test EPUB
        logger.info('\n🧪 正在生成并发送无版权风险测试 EPUB 进行连通性校验...');
        const tempDir = getProductTempDir();
        if (!fs.existsSync(tempDir)) {
          fs.mkdirSync(tempDir, { recursive: true });
        }
        testEpubPath = path.join(tempDir, `test_connection_${Date.now()}.epub`);

        const testDoc = {
          title: 'Kindle for Agents 首次连接测试书',
          author: 'Kindle for Agents Team',
          language: 'zh-CN',
          chapters: [
            {
              id: 'test_chap_1',
              title: '连接成功测试页',
              htmlContent: '<p>恭喜！Kindle for Agents 本地连接与邮件投递管道已成功跑通。</p>'
            }
          ]
        };

        await buildEpub(testDoc, testEpubPath);
        const valRes = await validateEpub(testEpubPath);

        if (!valRes.valid) {
          throw new Error('测试 EPUB 生成校验失败');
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
          updateJobStatus(job.jobId, 'failed', deliveryRes.error || '测试邮件投递失败', {
            error: {
              code: KindleErrorCode.DELIVERY_FAILED,
              message: deliveryRes.error || '测试邮件投递失败'
            }
          });
          const errOutput: MachineOutput = {
            ok: false,
            jobId: job.jobId,
            status: 'failed',
            error: {
              code: KindleErrorCode.DELIVERY_FAILED,
              message: `连接测试邮件投递失败: ${deliveryRes.error}。若提示网络或 TLS 建连失败请优先检查代理节点是否放行 SMTP 端口；若为认证失败请核对授权码/应用专用密码及 Amazon “Approved Personal Document E-mail List”设置。`
            }
          };
          outputResult(errOutput, isJson);
          process.exitCode = ExitCodes[KindleErrorCode.DELIVERY_FAILED];
          return;
        }

        updateJobStatus(job.jobId, 'provider_accepted', '测试邮件投递成功，已被邮件服务提供商接收');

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
        logger.info(`\n🔐 已通过${getCredentialStorageDescription()}安全保存发送配置。`);

        const successOutput: MachineOutput = {
          ok: true,
          jobId: job.jobId,
          status: 'provider_accepted',
          verified: false,
          message: `测试投递已被邮件服务商接收，但能力尚未部署完成。\n请在真实 Kindle 设备或 Kindle App 确认测试书《${testDoc.title}》出现，再运行 kindle confirm ${job.jobId}。`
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
      logger.info(`\n🎉 [成功] ${result.message}`);
      if (result.jobId) logger.info(`  Job ID: ${result.jobId}`);
      if (result.status) logger.info(`  当前状态: ${result.status}`);
      if (result.status === 'provider_accepted') {
        logger.info('  当前阶段: 等待 Kindle 设备确认；确认前不能视为能力部署完成');
      }
    } else {
      logger.error(`\n❌ [失败] (${result.error?.code}): ${result.error?.message}`);
    }
  }
}
