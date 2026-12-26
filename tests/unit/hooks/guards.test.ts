// The Claude Code PreToolUse hooks (.claude/hooks): exit 2 blocks the call, 0 lets it through.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function run(hook: string, tool_name: string, tool_input: Readonly<Record<string, string>>): number | null {
  const root = process.cwd();
  return spawnSync(process.execPath, [`.claude/hooks/${hook}`], {
    input: JSON.stringify({ tool_name, tool_input, cwd: root }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  }).status;
}

describe('guard-paths', () => {
  const guard = (tool: string, input: Readonly<Record<string, string>>) => run('guard-paths.mjs', tool, input);

  it.each([
    ['Read', { file_path: '.env' }],
    ['Bash', { command: 'cat .env' }],
    ['PowerShell', { command: 'Get-Content .env' }],
    ['PowerShell', { command: 'gc .\\.ENV.local' }],
    ['PowerShell', { command: 'Copy-Item android\\release.jks C:\\tmp' }],
    ['PowerShell', { command: 'Get-Content android\\key.properties' }],
    ['PowerShell', { command: 'Get-Content .env*' }],
    ['PowerShell', { command: 'gc a.txt,.env.local' }],
    ['Bash', { command: 'cat .env.*' }],
    ['Bash', { command: 'ls *.jks' }],
    ['PowerShell', { command: 'Select-String -Path android/*.properties -Pattern x' }],
    ['Grep', { pattern: 'x', glob: '*.properties' }],
    ['Grep', { pattern: 'x', glob: '**/*.{ts,properties}' }],
    ['Grep', { pattern: 'x', glob: '*.{jks,keystore}' }],
    ['Grep', { pattern: 'x', glob: '**/*' }],
    ['Grep', { pattern: 'KEY', path: '.env.production' }],
    ['Grep', { pattern: 'KEY', glob: '.env*' }],
    ['Grep', { pattern: 'KEY', glob: '**/{.env.local,a.ts}' }],
    ['Grep', { pattern: 'store', glob: '**/keystore.properties' }],
  ])('blocks a secret through %s %j', (tool, input) => {
    expect(guard(tool, input)).toBe(2);
  });

  it.each([
    ['Read', { file_path: '.env.example' }],
    ['PowerShell', { command: 'Get-Content .env.example' }],
    ['PowerShell', { command: '$env:PERF = 1; pnpm test' }],
    ['Grep', { pattern: 'import.meta.env', path: 'src' }],
    ['Bash', { command: 'cat android/gradle/wrapper/gradle-wrapper.properties' }],
    ['Grep', { pattern: 'x', glob: '**/*.ts' }],
    ['Grep', { pattern: 'x', glob: '**/*.{ts,tsx}' }],
    ['Grep', { pattern: 'x', glob: '!.env*' }],
    ['Grep', { pattern: 'x', path: 'public/atlases' }],
  ])('lets %s %j through', (tool, input) => {
    expect(guard(tool, input)).toBe(0);
  });
});

describe('.claude/settings.json', () => {
  const settings = JSON.parse(readFileSync('.claude/settings.json', 'utf8')) as {
    permissions: Record<'ask' | 'deny', string[]>;
  };

  it.each(['ask', 'deny'] as const)('%s: PowerShell has every Bash rule', (list) => {
    const of = (tool: string) =>
      settings.permissions[list].filter((r) => r.startsWith(`${tool}(`)).map((r) => r.slice(tool.length));
    expect(of('Bash')).not.toEqual([]);
    expect(of('PowerShell')).toEqual(of('Bash'));
  });
});

describe('git-read-only (the code-reviewer agent)', () => {
  const git = (command: string) => run('git-read-only.mjs', 'Bash', { command });

  it.each(['git diff', 'git diff origin/main...HEAD -- src/core', 'git show HEAD --stat', 'git log --oneline -5'])(
    'allows «%s»',
    (command) => {
      expect(git(command)).toBe(0);
    },
  );

  it.each([
    'git push',
    'git -c core.pager=x diff',
    'git diff --output=src/a.ts',
    'git diff --"output"=a.ts',
    'git diff --no-index /dev/null ../other.txt',
    'git diff --ext-diff',
    'git diff; rm -rf src',
    'git diff && git push',
    'git log | sh',
    'git diff > a.txt',
    'git show $(whoami)',
    'git diff\ngit push',
    'cat src/core/state.ts',
  ])('blocks «%s»', (command) => {
    expect(git(command)).toBe(2);
  });
});
