import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUNDLED_SKILLS,
  detectTargetSkillRoots,
  installBundledSkills
} from '../src/core/skills-installer';

describe('Kindle skills architecture', () => {
  const skillsRoot = path.join(process.cwd(), 'skills');
  const setupRoot = path.join(skillsRoot, 'kindle-setup');
  const sendRoot = path.join(skillsRoot, 'send-to-kindle');
  const routerRoot = path.join(skillsRoot, 'kindle-for-agents');
  const legacyRouterRoot = path.join(skillsRoot, 'kindle-bridge');
  const setupText = fs.readFileSync(path.join(setupRoot, 'SKILL.md'), 'utf-8');
  const setupAgentConfig = fs.readFileSync(
    path.join(setupRoot, 'agents', 'openai.yaml'),
    'utf-8'
  );
  const sendText = fs.readFileSync(path.join(sendRoot, 'SKILL.md'), 'utf-8');
  const routerText = fs.readFileSync(path.join(routerRoot, 'SKILL.md'), 'utf-8');
  const legacyRouterText = fs.readFileSync(
    path.join(legacyRouterRoot, 'SKILL.md'),
    'utf-8'
  );
  const stateMachine = fs.readFileSync(
    path.join(setupRoot, 'references', 'first-run-state-machine.md'),
    'utf-8'
  );
  const connectCommand = fs.readFileSync(
    path.join(process.cwd(), 'src', 'cli', 'commands', 'connect.ts'),
    'utf-8'
  );

  it('keeps first-run secrets and verification in the setup skill', () => {
    expect(setupText).not.toContain('[TODO');
    expect(setupText).toContain('kindle --json capability');
    expect(setupText).toContain('data.ready: true');
    expect(stateMachine).toContain('Auth code copied');
    expect(stateMachine).toContain('Auth code pasted');
    expect(stateMachine).toContain('Approve test send');
    expect(stateMachine).toContain('--test-send-confirmed');
    expect(stateMachine).toContain('Received on Kindle');
    expect(stateMachine).toContain('Settings ("设置") -> lower-left Account & Security ("账号与安全") -> new page Security Settings ("安全设置")');
    expect(setupText).toContain('Before the first user pause, actively open');
    expect(setupAgentConfig).toContain('Never delegate the initial QQ Mail open');
    expect(stateMachine).toContain('Do not ask the user to open the URL before attempting it yourself');
    expect(stateMachine).toContain('keep the QQ Mail tab open');
    expect(stateMachine).toContain('do not close the QQ Mail page');
    expect(stateMachine).toContain('open Amazon in a new tab or window');
    expect(stateMachine).toContain('kindle setup --open-terminal');
    expect(stateMachine).toContain('A missing terminal is a hard stop');
    expect(stateMachine).toContain('Terminal not open');
    expect(setupText).toContain('Never fall back to asking the user to send');
    expect(setupAgentConfig).toContain('on macOS use --open-terminal');
    expect(stateMachine).toContain('Preferences (right tab) -> expand Personal Document Settings');
    expect(connectCommand).toContain('open "Preferences" -> "Personal Document Settings"');
    expect(connectCommand).toContain('"Approved Personal Document E-mail List"');
    expect(
      fs.existsSync(path.join(setupRoot, 'assets', 'qq-manual-guide.svg'))
    ).toBe(true);
    expect(
      fs.existsSync(path.join(setupRoot, 'assets', 'gmail-manual-guide.svg'))
    ).toBe(true);

    const gmailStateMachine = fs.readFileSync(
      path.join(setupRoot, 'references', 'gmail-state-machine.md'),
      'utf-8'
    );

    expect(setupText).toContain('references/gmail-state-machine.md');
    expect(setupText).toContain('https://myaccount.google.com/apppasswords');
    expect(gmailStateMachine).toContain('kindle setup --open-terminal --provider gmail');
    expect(gmailStateMachine).toContain('App Password pasted');
    expect(gmailStateMachine).toContain('Received on Kindle');
  });

  it('keeps daily delivery small and routes setup instead of duplicating it', () => {
    expect(sendText).not.toContain('POP3/IMAP/SMTP');
    expect(sendText).not.toContain('ask the user to approve');
    expect(sendText).not.toContain('Ask for approval');
    expect(sendText).not.toContain('kindle --json confirm');
    expect(sendText).toContain('$kindle-setup');
    expect(sendText).toContain('--dry-run');
    expect(sendText).toContain('provider_accepted');
    expect(routerText).toContain('../send-to-kindle/SKILL.md');
    expect(routerText).toContain('../kindle-setup/SKILL.md');
    expect(routerText).not.toContain('Auth code copied');
    expect(legacyRouterText).toContain('$kindle-for-agents');
    expect(legacyRouterText).toContain('../send-to-kindle/SKILL.md');
  });

  it('ships one-time current-user bootstrap scripts for Windows and macOS', () => {
    const bootstrap = fs.readFileSync(
      path.join(process.cwd(), 'scripts', 'bootstrap.ps1'),
      'utf-8'
    );
    const macBootstrap = fs.readFileSync(
      path.join(process.cwd(), 'scripts', 'bootstrap.sh'),
      'utf-8'
    );
    expect(bootstrap).toContain('npm link');
    expect(bootstrap).toContain('npm uninstall --global kindle-bridge');
    expect(bootstrap).toContain("throw 'npm link failed.'");
    expect(bootstrap).toContain('.agents\\skills');
    expect(bootstrap).toContain("'kindle-for-agents'");
    expect(bootstrap).toContain("'kindle-bridge'");
    expect(bootstrap).toContain('kindle --json capability');
    expect(macBootstrap).toContain('npm link');
    expect(macBootstrap).toContain('npm uninstall --global kindle-bridge');
    expect(macBootstrap).toContain('.agents/skills');
    expect(macBootstrap).toContain('kindle --json capability');
  });
});

describe('Multi-agent skills installer', () => {
  const tempDirs: string[] = [];

  function createTempHome(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kindle-skills-test-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('populates only .agents/skills when host config directories are absent', () => {
    const homeDir = createTempHome();
    const result = installBundledSkills({ homeDir });
    const agentsRoot = path.join(homeDir, '.agents', 'skills');

    expect(result.installedRoots).toEqual([agentsRoot]);
    expect(result.skills).toEqual([...BUNDLED_SKILLS]);
    expect(result.backups).toEqual([]);

    for (const skill of BUNDLED_SKILLS) {
      expect(
        fs.existsSync(path.join(agentsRoot, skill, 'SKILL.md'))
      ).toBe(true);
    }

    expect(fs.existsSync(path.join(homeDir, '.claude', 'skills'))).toBe(false);
    expect(
      fs.existsSync(path.join(homeDir, '.gemini', 'config', 'skills'))
    ).toBe(false);
  });

  it('syncs skills to .claude/skills and .gemini/config/skills only when detected', () => {
    const homeDir = createTempHome();
    fs.mkdirSync(path.join(homeDir, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(homeDir, '.gemini', 'antigravity'), {
      recursive: true
    });
    const extraTarget = path.join(homeDir, 'custom-agent', 'skills');

    const detected = detectTargetSkillRoots(homeDir, [extraTarget, extraTarget]);
    const agentsRoot = path.join(homeDir, '.agents', 'skills');
    const claudeRoot = path.join(homeDir, '.claude', 'skills');
    const geminiRoot = path.join(homeDir, '.gemini', 'config', 'skills');

    expect(detected).toEqual([
      agentsRoot,
      claudeRoot,
      geminiRoot,
      extraTarget
    ]);

    const result = installBundledSkills({
      homeDir,
      extraTargets: [extraTarget]
    });

    expect(result.installedRoots).toEqual([
      agentsRoot,
      claudeRoot,
      geminiRoot,
      extraTarget
    ]);

    for (const root of [agentsRoot, claudeRoot, geminiRoot, extraTarget]) {
      for (const skill of BUNDLED_SKILLS) {
        expect(fs.existsSync(path.join(root, skill, 'SKILL.md'))).toBe(true);
      }
    }
  });

  it('backs up existing skills before overwriting them', () => {
    const homeDir = createTempHome();
    const agentsRoot = path.join(homeDir, '.agents', 'skills');
    const existingSetupDir = path.join(agentsRoot, 'kindle-setup');
    fs.mkdirSync(existingSetupDir, { recursive: true });
    fs.writeFileSync(
      path.join(existingSetupDir, 'SKILL.md'),
      'old-setup-content',
      'utf-8'
    );
    fs.writeFileSync(
      path.join(existingSetupDir, 'stale-marker.txt'),
      'legacy',
      'utf-8'
    );

    const claudeDir = path.join(homeDir, '.claude');
    const existingClaudeSkill = path.join(
      claudeDir,
      'skills',
      'send-to-kindle'
    );
    fs.mkdirSync(existingClaudeSkill, { recursive: true });
    fs.writeFileSync(
      path.join(existingClaudeSkill, 'SKILL.md'),
      'old-claude-send',
      'utf-8'
    );

    const result = installBundledSkills({ homeDir });

    expect(result.backups).toHaveLength(2);
    const backupRoot = path.join(
      homeDir,
      '.agents',
      'skill-backups',
      'kindle-for-agents'
    );
    for (const backupPath of result.backups) {
      expect(backupPath.startsWith(backupRoot)).toBe(true);
      expect(fs.existsSync(backupPath)).toBe(true);
    }

    const agentsBackup = result.backups.find((entry) =>
      path.basename(entry).startsWith('agents-kindle-setup-')
    );
    const claudeBackup = result.backups.find((entry) =>
      path.basename(entry).startsWith('claude-send-to-kindle-')
    );
    expect(agentsBackup).toBeDefined();
    expect(claudeBackup).toBeDefined();
    expect(
      fs.readFileSync(path.join(agentsBackup!, 'stale-marker.txt'), 'utf-8')
    ).toBe('legacy');
    expect(
      fs.readFileSync(path.join(claudeBackup!, 'SKILL.md'), 'utf-8')
    ).toBe('old-claude-send');

    expect(
      fs.existsSync(path.join(existingSetupDir, 'stale-marker.txt'))
    ).toBe(false);
    expect(
      fs.readFileSync(path.join(existingSetupDir, 'SKILL.md'), 'utf-8')
    ).not.toBe('old-setup-content');
  });
});
