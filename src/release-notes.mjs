const CONVENTIONAL_RE = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s+(.+)$/;

const SECTION_LABELS = {
  breaking: 'Breaking Changes',
  security: 'Security',
  feat: 'Features',
  fix: 'Bug Fixes',
  perf: 'Performance',
  refactor: 'Refactoring',
  docs: 'Documentation',
  ci: 'CI & Tooling',
  other: 'Other Changes',
};

/**
 * Parse raw commit lines (one commit subject per line) into structured Conventional Commit entries.
 * @param {string} text
 * @returns {Array<{type: string, scope: string | null, breaking: boolean, description: string, raw: string}>}
 */
export function parseCommitLines(text) {
  if (!text || !text.trim()) {
    return [];
  }

  const entries = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    const stripped = trimmed.replace(/^[0-9a-f]{7,40}\s+/i, '');
    const match = CONVENTIONAL_RE.exec(stripped);

    if (match) {
      const [, rawType, scope, bang, description] = match;
      const type = rawType.toLowerCase();
      entries.push({
        type,
        scope: scope || null,
        breaking: Boolean(bang) || /BREAKING CHANGE:/i.test(stripped),
        description: description.trim(),
        raw: trimmed,
      });
    } else {
      entries.push({
        type: 'other',
        scope: null,
        breaking: /BREAKING CHANGE:/i.test(stripped),
        description: stripped,
        raw: trimmed,
      });
    }
  }

  return entries;
}

/**
 * Group parsed commits into Keep-a-Changelog release note sections.
 * @param {string} text
 * @param {{ version?: string, date?: string }} [options]
 * @returns {{ version: string, date: string, sections: Record<string, Array<{type: string, scope: string | null, breaking: boolean, description: string, raw: string}>>, totalCommits: number }}
 */
export function generateReleaseNotes(text, options = {}) {
  const version = options.version || 'Unreleased';
  const date = options.date || new Date().toISOString().slice(0, 10);
  const commits = parseCommitLines(text);

  const sections = {
    breaking: [],
    security: [],
    feat: [],
    fix: [],
    perf: [],
    refactor: [],
    docs: [],
    ci: [],
    other: [],
  };

  for (const commit of commits) {
    if (commit.breaking) {
      sections.breaking.push(commit);
    }
    if (Object.hasOwn(sections, commit.type) && commit.type !== 'breaking') {
      sections[commit.type].push(commit);
    } else if (!commit.breaking) {
      sections.other.push(commit);
    }
  }

  return {
    version,
    date,
    sections,
    totalCommits: commits.length,
  };
}

/**
 * Render release notes data into Keep-a-Changelog Markdown.
 * @param {ReturnType<typeof generateReleaseNotes>} data
 * @returns {string}
 */
export function formatReleaseNotesMarkdown(data) {
  const lines = [`## [${data.version}] - ${data.date}`, ``];
  let hasContent = false;

  for (const [key, label] of Object.entries(SECTION_LABELS)) {
    const items = data.sections[key] || [];
    if (items.length === 0) {
      continue;
    }
    hasContent = true;
    lines.push(`### ${label}`, ``);
    for (const item of items) {
      const prefix = item.scope ? `**${item.scope}**: ` : '';
      lines.push(`- ${prefix}${item.description}`);
    }
    lines.push(``);
  }

  if (!hasContent) {
    lines.push(`- No commits provided.`);
  }

  return lines.join('\n').trimEnd();
}
