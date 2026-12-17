const WORKFLOW_PATH_RE = /^\.github\/workflows\/.+\.(ya?ml)$/i;
const LOCK_OR_MANIFEST_RE = /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb|Cargo\.lock|go\.sum|requirements.*\.txt|pyproject\.toml)$/i;
const SECURITY_PATH_RE = /(auth|crypto|token|secret|permission|policy|security|middleware|oauth|session|rbac)/i;
const TEST_PATH_RE = /(^|\/)(test|tests|__tests__)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$|^test_.*\.py$/i;
const SOURCE_PATH_RE = /\.(mjs|cjs|js|ts|tsx|jsx|py|go|rs|java|rb|php|cs|c|cpp|h|hpp|sh|ps1)$/i;

/**
 * Parse a unified git diff into per-file insertion and deletion counts.
 * @param {string} diffText
 * @returns {Array<{path: string, insertions: number, deletions: number, isNew: boolean, isDeleted: boolean}>}
 */
export function parseUnifiedDiff(diffText) {
  if (!diffText || !diffText.trim()) {
    return [];
  }

  const lines = diffText.split(/\r?\n/);
  const files = [];
  let current = null;

  const pushCurrent = () => {
    if (current) {
      files.push(current);
      current = null;
    }
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      pushCurrent();
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      current = {
        path: match ? match[2] : 'unknown',
        insertions: 0,
        deletions: 0,
        isNew: false,
        isDeleted: false,
      };
      continue;
    }

    if (!current) {
      if (line.startsWith('+++ b/')) {
        current = {
          path: line.slice(6).trim(),
          insertions: 0,
          deletions: 0,
          isNew: false,
          isDeleted: false,
        };
      }
      continue;
    }

    if (line.startsWith('new file mode ')) {
      current.isNew = true;
    } else if (line.startsWith('deleted file mode ')) {
      current.isDeleted = true;
    } else if (line.startsWith('+++ b/')) {
      const nextPath = line.slice(6).trim();
      if (nextPath && nextPath !== '/dev/null') {
        current.path = nextPath;
      }
    } else if (line.startsWith('+') && !line.startsWith('+++')) {
      current.insertions += 1;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      current.deletions += 1;
    }
  }

  pushCurrent();
  return files;
}

/**
 * Analyze a unified diff and compute a deterministic maintainer risk report.
 * @param {string} diffText
 * @returns {{
 *   riskLevel: 'low' | 'medium' | 'high',
 *   riskScore: number,
 *   totals: { files: number, insertions: number, deletions: number, changedLines: number },
 *   signals: Array<{ id: string, severity: 'low' | 'medium' | 'high', message: string, files: string[] }>,
 *   files: Array<{path: string, insertions: number, deletions: number, isNew: boolean, isDeleted: boolean}>,
 *   checklist: string[]
 * }}
 */
export function analyzeDiff(diffText) {
  const files = parseUnifiedDiff(diffText);
  const insertions = files.reduce((sum, f) => sum + f.insertions, 0);
  const deletions = files.reduce((sum, f) => sum + f.deletions, 0);
  const changedLines = insertions + deletions;

  const workflowFiles = files.filter((f) => WORKFLOW_PATH_RE.test(f.path)).map((f) => f.path);
  const lockFiles = files.filter((f) => LOCK_OR_MANIFEST_RE.test(f.path)).map((f) => f.path);
  const securityFiles = files.filter((f) => SECURITY_PATH_RE.test(f.path)).map((f) => f.path);
  const testFiles = files.filter((f) => TEST_PATH_RE.test(f.path)).map((f) => f.path);
  const sourceFiles = files
    .filter((f) => SOURCE_PATH_RE.test(f.path) && !TEST_PATH_RE.test(f.path))
    .map((f) => f.path);

  const signals = [];
  let riskScore = 0;

  if (workflowFiles.length > 0) {
    riskScore += 35;
    signals.push({
      id: 'workflow-change',
      severity: 'high',
      message: 'Modifies GitHub Actions workflow definitions; verify permissions, triggers, and third-party action pins.',
      files: workflowFiles,
    });
  }

  if (securityFiles.length > 0) {
    riskScore += 35;
    signals.push({
      id: 'security-sensitive-path',
      severity: 'high',
      message: 'Touches security-sensitive modules (auth/crypto/permissions/tokens); require thorough maintainer review.',
      files: securityFiles,
    });
  }

  if (lockFiles.length > 0) {
    riskScore += 20;
    signals.push({
      id: 'dependency-manifest',
      severity: 'medium',
      message: 'Changes dependency manifests or lockfiles; verify supply-chain integrity and license compatibility.',
      files: lockFiles,
    });
  }

  if (changedLines > 300) {
    riskScore += 20;
    signals.push({
      id: 'large-diff',
      severity: 'medium',
      message: `Large diff (${changedLines} changed lines across ${files.length} files); consider splitting or reviewing commit-by-commit.`,
      files: [],
    });
  }

  if (sourceFiles.length > 0 && testFiles.length === 0) {
    riskScore += 15;
    signals.push({
      id: 'missing-tests',
      severity: 'medium',
      message: 'Modifies source files without accompanying test updates.',
      files: sourceFiles,
    });
  }

  riskScore = Math.min(100, riskScore);

  let riskLevel = 'low';
  if (riskScore >= 50 || signals.some((s) => s.severity === 'high')) {
    riskLevel = 'high';
  } else if (riskScore >= 20 || signals.length > 0) {
    riskLevel = 'medium';
  }

  const checklist = [
    'Confirm PR scope matches linked issue or maintainer roadmap.',
    ...(workflowFiles.length > 0 ? ['Run `codex-oss-kit audit-actions` on updated workflow files.'] : []),
    ...(securityFiles.length > 0 ? ['Verify authentication, authorization, and secret-handling invariants.'] : []),
    ...(lockFiles.length > 0 ? ['Review newly added or bumped transitive dependencies in lockfiles.'] : []),
    ...(sourceFiles.length > 0 && testFiles.length === 0
      ? ['Ask contributor to add regression tests or document why tests are not applicable.']
      : ['Verify all unit and integration tests pass in CI.']),
  ];

  return {
    riskLevel,
    riskScore,
    totals: {
      files: files.length,
      insertions,
      deletions,
      changedLines,
    },
    signals,
    files,
    checklist,
  };
}

/**
 * Format a PR triage report as concise Markdown suitable for PR comments or job summaries.
 * @param {ReturnType<typeof analyzeDiff>} report
 * @returns {string}
 */
export function formatTriageMarkdown(report) {
  const lines = [
    `## PR Triage Summary`,
    ``,
    `- **Risk Level**: \`${report.riskLevel.toUpperCase()}\` (score: ${report.riskScore}/100)`,
    `- **Scope**: ${report.totals.files} file(s), +${report.totals.insertions} / -${report.totals.deletions} (${report.totals.changedLines} changed lines)`,
    ``,
  ];

  if (report.signals.length === 0) {
    lines.push(`### Signals`, ``, `- No elevated risk signals detected.`, ``);
  } else {
    lines.push(`### Signals`, ``);
    for (const sig of report.signals) {
      const fileNote = sig.files.length > 0 ? ` (${sig.files.map((f) => `\`${f}\``).join(', ')})` : '';
      lines.push(`- **[${sig.severity.toUpperCase()}]** \`${sig.id}\`: ${sig.message}${fileNote}`);
    }
    lines.push(``);
  }

  lines.push(`### Maintainer & Codex Review Checklist`, ``);
  for (const item of report.checklist) {
    lines.push(`- [ ] ${item}`);
  }

  return lines.join('\n');
}
