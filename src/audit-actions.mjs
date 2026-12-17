import fs from 'node:fs/promises';
import path from 'node:path';

const UNTRUSTED_EXPR_RE = /\$\{\{\s*github\.event\.(?:issue\.(?:title|body)|pull_request\.(?:title|body)|comment\.body|review\.body|review_comment\.body|discussion\.(?:title|body)|head_ref|commits\[[^\]]+\]\.message)\s*\}\}/i;
const HARDCODED_SECRET_RE = /\b(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b/;
const USES_LINE_RE = /^\s*(?:-\s*)?uses:\s*['"]?([^\s'"#]+)['"]?/;

/**
 * Audit a single GitHub Actions workflow YAML string for common security and supply-chain risks.
 * @param {string} filePath
 * @param {string} content
 * @returns {Array<{file: string, line: number, rule: string, severity: 'high' | 'medium' | 'low', message: string}>}
 */
export function auditWorkflowContent(filePath, content) {
  const findings = [];
  const lines = content.split(/\r?\n/);

  const hasPullRequestTarget = /^\s*pull_request_target\s*:/m.test(content) || /\bon:\s*\[[^\]]*pull_request_target/.test(content);
  const hasTopLevelPermissions = /^permissions\s*:/m.test(content);
  const hasWriteAll = /^\s*permissions\s*:\s*write-all\b/m.test(content);

  if (hasWriteAll) {
    const lineNum = lines.findIndex((l) => /^\s*permissions\s*:\s*write-all\b/.test(l)) + 1;
    findings.push({
      file: filePath,
      line: lineNum || 1,
      rule: 'write-all-permissions',
      severity: 'medium',
      message: 'Workflow grants `permissions: write-all`. Scope GITHUB_TOKEN permissions to the minimum required.',
    });
  } else if (!hasTopLevelPermissions) {
    findings.push({
      file: filePath,
      line: 1,
      rule: 'missing-permissions',
      severity: 'medium',
      message: 'Workflow is missing a top-level `permissions:` declaration (least-privilege best practice).',
    });
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) {
      continue;
    }

    if (hasPullRequestTarget && /github\.event\.pull_request\.head\.(ref|sha)/.test(line)) {
      findings.push({
        file: filePath,
        line: lineNo,
        rule: 'pull-request-target-checkout',
        severity: 'high',
        message: 'Checks out untrusted PR head ref/sha inside a `pull_request_target` workflow (pwn-request risk).',
      });
    }

    if (UNTRUSTED_EXPR_RE.test(line)) {
      findings.push({
        file: filePath,
        line: lineNo,
        rule: 'script-injection',
        severity: 'high',
        message: 'Potential shell/script injection from untrusted `github.event.*` expression; pass via an `env:` variable instead.',
      });
    }

    if (HARDCODED_SECRET_RE.test(line)) {
      findings.push({
        file: filePath,
        line: lineNo,
        rule: 'hardcoded-secret',
        severity: 'high',
        message: 'Potential hardcoded API key or token detected; store credentials in GitHub Secrets.',
      });
    }

    const usesMatch = USES_LINE_RE.exec(line);
    if (usesMatch) {
      const ref = usesMatch[1];
      if (!ref.startsWith('./') && !ref.startsWith('docker://')) {
        const atIdx = ref.lastIndexOf('@');
        const version = atIdx >= 0 ? ref.slice(atIdx + 1) : '';
        if (version === 'main' || version === 'master' || version === 'HEAD') {
          findings.push({
            file: filePath,
            line: lineNo,
            rule: 'mutable-action-ref',
            severity: 'medium',
            message: `Action \`${ref}\` uses mutable branch ref \`@${version}\`; pin to a release tag or commit SHA.`,
          });
        }
      }
    }
  }

  return findings;
}

/**
 * Scan `.github/workflows` inside `rootDir` and aggregate security audit results.
 * @param {string} rootDir
 * @returns {Promise<{
 *   rootDir: string,
 *   scannedFiles: string[],
 *   findings: Array<{file: string, line: number, rule: string, severity: 'high' | 'medium' | 'low', message: string}>,
 *   summary: { high: number, medium: number, low: number, total: number }
 * }>} 
 */
export async function auditActionsDir(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const workflowsDir = path.join(resolvedRoot, '.github', 'workflows');
  let entries = [];

  try {
    entries = await fs.readdir(workflowsDir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return {
        rootDir: resolvedRoot,
        scannedFiles: [],
        findings: [],
        summary: { high: 0, medium: 0, low: 0, total: 0 },
      };
    }
    throw err;
  }

  const workflowFiles = entries
    .filter((e) => e.isFile() && /\.(ya?ml)$/i.test(e.name))
    .map((e) => e.name)
    .sort();

  const scannedFiles = [];
  const findings = [];

  for (const name of workflowFiles) {
    const absPath = path.join(workflowsDir, name);
    const relPath = path.join('.github', 'workflows', name).replaceAll('\\', '/');
    const content = await fs.readFile(absPath, 'utf8');
    scannedFiles.push(relPath);
    findings.push(...auditWorkflowContent(relPath, content));
  }

  const summary = {
    high: findings.filter((f) => f.severity === 'high').length,
    medium: findings.filter((f) => f.severity === 'medium').length,
    low: findings.filter((f) => f.severity === 'low').length,
    total: findings.length,
  };

  return {
    rootDir: resolvedRoot,
    scannedFiles,
    findings,
    summary,
  };
}

/**
 * Format an actions security audit report as Markdown.
 * @param {Awaited<ReturnType<typeof auditActionsDir>>} report
 * @returns {string}
 */
export function formatAuditMarkdown(report) {
  const lines = [
    `## GitHub Actions Security Audit`,
    ``,
    `- **Scanned Workflows**: ${report.scannedFiles.length}`,
    `- **Findings**: ${report.summary.total} (high: ${report.summary.high}, medium: ${report.summary.medium}, low: ${report.summary.low})`,
    ``,
  ];

  if (report.findings.length === 0) {
    lines.push(`No workflow security issues found.`);
    return lines.join('\n');
  }

  for (const f of report.findings) {
    lines.push(`- **[${f.severity.toUpperCase()}]** \`${f.file}:${f.line}\` (\`${f.rule}\`) — ${f.message}`);
  }

  return lines.join('\n');
}
