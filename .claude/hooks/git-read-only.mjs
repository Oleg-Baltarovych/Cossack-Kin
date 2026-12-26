// PreToolUse hook of a read-only agent (code-reviewer): Bash runs one `git diff|log|show|status` and nothing else.
// Exit 2 = block, stderr is shown to Claude. Exit 0 = no decision.
import { readFileSync } from 'node:fs';

let command = '';
try {
  command = String(JSON.parse(readFileSync(0, 'utf8'))?.tool_input?.command ?? '').trim();
} catch {
  // Unreadable input: `command` stays empty and is refused below.
}

const readOnly = /^git (?:diff|log|show|status)(?: |$)/.test(command);
// No second command, substitution or redirect; no option that writes a file, runs a program or reads outside the repo.
const shell = /[;&|<>$`\r\n]/.test(command);
const unsafe = /(?:^|\s)--(?:output|ext-diff|textconv|no-index)/.test(command.replace(/["'\\]/g, ''));

if (!readOnly || shell || unsafe) {
  process.stderr.write(
    'Blocked by .claude/hooks/git-read-only.mjs: this agent may run only a single `git diff|log|show|status`, without pipes or redirects. Use Read, Grep and Glob for files.\n',
  );
  process.exit(2);
}
process.exit(0);
