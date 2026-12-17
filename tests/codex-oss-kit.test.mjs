import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { parseUnifiedDiff, analyzeDiff, formatTriageMarkdown } from '../src/triage.mjs';
import { auditWorkflowContent, auditActionsDir } from '../src/audit-actions.mjs';
import { generateReleaseNotes, formatReleaseNotesMarkdown } from '../src/release-notes.mjs';
import { detectProjectProfile, renderAgentsMarkdown, writeAgentsFile } from '../src/init-agents.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'bin', 'codex-oss-kit.mjs');

test('triage: parses unified diff and detects high-risk workflow and security edits', () => {
  const diff = [
    'diff --git a/.github/workflows/deploy.yml b/.github/workflows/deploy.yml',
    '--- a/.github/workflows/deploy.yml',
    '+++ b/.github/workflows/deploy.yml',
    '@@ -1,2 +1,3 @@',
    ' on: push',
    '+permissions: read-all',
    'diff --git a/src/auth/token.mjs b/src/auth/token.mjs',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/src/auth/token.mjs',
    '@@ -0,0 +1,2 @@',
    '+export function verifyToken(t) {',
    '+  return Boolean(t);',
    '+}',
  ].join('\n');

  const files = parseUnifiedDiff(diff);
  assert.equal(files.length, 2);
  assert.equal(files[0].path, '.github/workflows/deploy.yml');
  assert.equal(files[1].isNew, true);

  const report = analyzeDiff(diff);
  assert.equal(report.riskLevel, 'high');
  assert.ok(report.riskScore >= 70);
  assert.ok(report.signals.some((s) => s.id === 'workflow-change'));
  assert.ok(report.signals.some((s) => s.id === 'security-sensitive-path'));
  assert.ok(report.signals.some((s) => s.id === 'missing-tests'));

  const md = formatTriageMarkdown(report);
  assert.match(md, /Risk Level.*HIGH/);
  assert.match(md, /Maintainer & Codex Review Checklist/);
});

test('triage: marks docs-only diff as low risk', () => {
  const diff = [
    'diff --git a/README.md b/README.md',
    '--- a/README.md',
    '+++ b/README.md',
    '@@ -1 +1,2 @@',
    ' # Title',
    '+Added clarifying example.',
  ].join('\n');

  const report = analyzeDiff(diff);
  assert.equal(report.riskLevel, 'low');
  assert.equal(report.riskScore, 0);
  assert.equal(report.signals.length, 0);
});

test('audit-actions: catches pwn-request, script injection, mutable ref, and missing permissions', () => {
  const unsafeYaml = [
    'name: Unsafe PR Bot',
    'on:',
    '  pull_request_target:',
    'jobs:',
    '  check:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@main',
    '        with:',
    '          ref: ${{ github.event.pull_request.head.sha }}',
    '      - run: echo "${{ github.event.pull_request.title }}"',
  ].join('\n');

  const findings = auditWorkflowContent('.github/workflows/unsafe.yml', unsafeYaml);
  const rules = new Set(findings.map((f) => f.rule));
  assert.ok(rules.has('missing-permissions'));
  assert.ok(rules.has('mutable-action-ref'));
  assert.ok(rules.has('pull-request-target-checkout'));
  assert.ok(rules.has('script-injection'));
});

test('audit-actions: passes cleanly on repository own ci.yml', async () => {
  const report = await auditActionsDir(REPO_ROOT);
  assert.ok(report.scannedFiles.includes('.github/workflows/ci.yml'));
  assert.equal(report.summary.total, 0);
});

test('release-notes: categorizes conventional commits and breaking changes', () => {
  const commits = [
    'abc1234 feat(cli): add triage command',
    'def5678 fix(audit)!: treat unpinned @main as medium severity',
    '1122334 security: block untrusted pull_request_target checkouts',
    '4455667 docs: update README badges',
  ].join('\n');

  const data = generateReleaseNotes(commits, { version: '0.1.0', date: '2026-12-17' });
  assert.equal(data.totalCommits, 4);
  assert.equal(data.sections.breaking.length, 1);
  assert.equal(data.sections.feat.length, 1);
  assert.equal(data.sections.security.length, 1);

  const md = formatReleaseNotesMarkdown(data);
  assert.match(md, /## \[0\.1\.0\] - 2026-12-17/);
  assert.match(md, /### Breaking Changes/);
  assert.match(md, /### Security/);
  assert.match(md, /### Features/);
});

test('init-agents: detects node project profile and writes AGENTS.md in temp dir', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-oss-kit-'));
  try {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'sample-oss', scripts: { test: 'node --test' } }),
      'utf8',
    );
    const profile = await detectProjectProfile(tmpDir);
    assert.deepEqual(profile.ecosystems, ['node']);
    assert.equal(profile.testCommand, '`npm test`');

    const rendered = renderAgentsMarkdown(profile);
    assert.match(rendered, /OpenAI Codex/);
    assert.match(rendered, /`npm test`/);

    const res = await writeAgentsFile(tmpDir, { write: true });
    assert.equal(res.written, true);
    const saved = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    assert.equal(saved, rendered);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('CLI end-to-end: --version, audit-actions, triage, and release-notes work', async () => {
  const ver = await execFileAsync(process.execPath, [CLI_PATH, '--version']);
  assert.equal(ver.stdout.trim(), '0.1.0');

  const audit = await execFileAsync(process.execPath, [CLI_PATH, 'audit-actions', REPO_ROOT, '--fail-on', 'medium']);
  assert.match(audit.stdout, /Findings\*\*: 0/);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-oss-cli-'));
  try {
    const diffPath = path.join(tmpDir, 'sample.diff');
    await fs.writeFile(
      diffPath,
      'diff --git a/package.json b/package.json\n--- a/package.json\n+++ b/package.json\n@@ -1 +1 @@\n-a\n+b\n',
      'utf8',
    );
    const triage = await execFileAsync(process.execPath, [CLI_PATH, 'triage', '--file', diffPath, '--format', 'json']);
    const parsed = JSON.parse(triage.stdout);
    assert.equal(parsed.riskLevel, 'medium');

    const commitsPath = path.join(tmpDir, 'commits.txt');
    await fs.writeFile(commitsPath, 'feat: initial release\n', 'utf8');
    const notes = await execFileAsync(process.execPath, [
      CLI_PATH,
      'release-notes',
      '--file',
      commitsPath,
      '--version',
      '0.1.0',
      '--date',
      '2026-12-17',
    ]);
    assert.match(notes.stdout, /## \[0\.1\.0\] - 2026-12-17/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
