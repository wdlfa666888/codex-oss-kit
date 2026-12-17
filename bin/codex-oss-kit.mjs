#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeDiff, formatTriageMarkdown } from '../src/triage.mjs';
import { auditActionsDir, formatAuditMarkdown } from '../src/audit-actions.mjs';
import { generateReleaseNotes, formatReleaseNotesMarkdown } from '../src/release-notes.mjs';
import { writeAgentsFile } from '../src/init-agents.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_PATH = path.resolve(__dirname, '..', 'package.json');

async function getVersion() {
  try {
    const raw = await fs.readFile(PKG_PATH, 'utf8');
    return JSON.parse(raw).version || '0.1.0';
  } catch {
    return '0.1.0';
  }
}

function parseFlags(args) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      flags.help = true;
    } else if (arg === '-v') {
      flags.versionFlag = true;
    } else if (arg === '--write') {
      flags.write = true;
    } else if (arg === '--force') {
      flags.force = true;
    } else if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

async function readStdin() {
  if (process.stdin.isTTY) {
    return '';
  }
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function printHelp() {
  console.log(`codex-oss-kit — Open-source maintainer CLI for PR triage, Actions security, release notes, and AGENTS.md

Usage:
  codex-oss-kit <command> [options]

Commands:
  triage [--file <diff>] [--format md|json]
      Analyze a unified git diff and output risk score, signals, and review checklist.

  audit-actions [dir] [--format md|json] [--fail-on high|medium|any]
      Scan .github/workflows/*.yml for security and supply-chain issues.

  release-notes [--file <commits>] [--version <ver>] [--date <YYYY-MM-DD>] [--format md|json]
      Generate Keep-a-Changelog release notes from Conventional Commit lines.

  init-agents [dir] [--write] [--force]
      Inspect repository stack and generate an AGENTS.md guide for Codex workflows.

Options:
  -h, --help       Show this help message
  -v, --version    Show CLI version`);
}

function shouldFailAudit(summary, failOn) {
  if (!failOn || failOn === 'none') {
    return false;
  }
  if (failOn === 'high') {
    return summary.high > 0;
  }
  if (failOn === 'medium') {
    return summary.high > 0 || summary.medium > 0;
  }
  if (failOn === 'any') {
    return summary.total > 0;
  }
  throw new Error(`Invalid --fail-on value: ${failOn}. Expected high, medium, any, or none.`);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    printHelp();
    return;
  }
  if (argv[0] === '--version' || argv[0] === '-v') {
    console.log(await getVersion());
    return;
  }

  const [command, ...rest] = argv;
  const { positionals, flags } = parseFlags(rest);
  if (flags.help) {
    printHelp();
    return;
  }

  const format = flags.format === 'json' ? 'json' : 'md';

  if (command === 'triage') {
    const filePath = flags.file || positionals[0];
    const diffText = filePath ? await fs.readFile(path.resolve(filePath), 'utf8') : await readStdin();
    if (!diffText.trim()) {
      console.error('Error: provide a unified diff via --file <path> or stdin.');
      process.exitCode = 1;
      return;
    }
    const report = analyzeDiff(diffText);
    console.log(format === 'json' ? JSON.stringify(report, null, 2) : formatTriageMarkdown(report));
    return;
  }

  if (command === 'audit-actions') {
    const targetDir = positionals[0] || '.';
    const report = await auditActionsDir(targetDir);
    console.log(format === 'json' ? JSON.stringify(report, null, 2) : formatAuditMarkdown(report));
    const failOn = typeof flags['fail-on'] === 'string' ? flags['fail-on'] : 'high';
    if (shouldFailAudit(report.summary, failOn)) {
      process.exitCode = 1;
    }
    return;
  }

  if (command === 'release-notes') {
    const filePath = flags.file || positionals[0];
    const commitText = filePath ? await fs.readFile(path.resolve(filePath), 'utf8') : await readStdin();
    if (!commitText.trim()) {
      console.error('Error: provide commit lines via --file <path> or stdin.');
      process.exitCode = 1;
      return;
    }
    const data = generateReleaseNotes(commitText, {
      version: typeof flags.version === 'string' ? flags.version : 'Unreleased',
      date: typeof flags.date === 'string' ? flags.date : undefined,
    });
    console.log(format === 'json' ? JSON.stringify(data, null, 2) : formatReleaseNotesMarkdown(data));
    return;
  }

  if (command === 'init-agents') {
    const targetDir = positionals[0] || '.';
    const res = await writeAgentsFile(targetDir, {
      write: Boolean(flags.write),
      force: Boolean(flags.force),
    });
    if (res.written) {
      console.log(`Wrote ${res.targetPath}`);
    } else {
      console.log(res.content);
    }
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
});
