import fs from 'node:fs/promises';
import path from 'node:path';

async function exists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Inspect `rootDir` to detect languages, test commands, and existing GitHub Actions workflows.
 * @param {string} rootDir
 * @returns {Promise<{
 *   name: string,
 *   ecosystems: string[],
 *   testCommand: string,
 *   hasWorkflows: boolean,
 *   hasSecurityPolicy: boolean
 * }>} 
 */
export async function detectProjectProfile(rootDir) {
  const resolved = path.resolve(rootDir);
  const name = path.basename(resolved);
  const ecosystems = [];
  let testCommand = 'Run the project test suite before opening a PR.';

  const pkgPath = path.join(resolved, 'package.json');
  if (await exists(pkgPath)) {
    ecosystems.push('node');
    try {
      const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8'));
      if (pkg.scripts && pkg.scripts.test) {
        testCommand = '`npm test`';
      }
    } catch {
      testCommand = '`npm test`';
    }
  }

  if ((await exists(path.join(resolved, 'pyproject.toml'))) || (await exists(path.join(resolved, 'requirements.txt')))) {
    ecosystems.push('python');
    if (ecosystems.length === 1) {
      testCommand = '`pytest`';
    }
  }

  if (await exists(path.join(resolved, 'Cargo.toml'))) {
    ecosystems.push('rust');
    if (ecosystems.length === 1) {
      testCommand = '`cargo test`';
    }
  }

  if (await exists(path.join(resolved, 'go.mod'))) {
    ecosystems.push('go');
    if (ecosystems.length === 1) {
      testCommand = '`go test ./...`';
    }
  }

  const hasWorkflows = await exists(path.join(resolved, '.github', 'workflows'));
  const hasSecurityPolicy = await exists(path.join(resolved, 'SECURITY.md'));

  return {
    name,
    ecosystems,
    testCommand,
    hasWorkflows,
    hasSecurityPolicy,
  };
}

/**
 * Render an `AGENTS.md` instruction file tailored for OpenAI Codex maintainer workflows.
 * @param {Awaited<ReturnType<typeof detectProjectProfile>>} profile
 * @returns {string}
 */
export function renderAgentsMarkdown(profile) {
  const stackLabel = profile.ecosystems.length > 0 ? profile.ecosystems.join(', ') : 'general';

  return [
    `# AGENTS.md — ${profile.name}`,
    ``,
    `Instructions for coding agents (including OpenAI Codex) and contributors working in this repository.`,
    ``,
    `## Repository Profile`,
    `- **Detected stack**: ${stackLabel}`,
    `- **Verification command**: ${profile.testCommand}`,
    `- **GitHub Actions workflows present**: ${profile.hasWorkflows ? 'yes' : 'no'}`,
    `- **Security policy (\`SECURITY.md\`) present**: ${profile.hasSecurityPolicy ? 'yes' : 'no'}`,
    ``,
    `## Engineering & Maintenance Rules`,
    `1. Keep changes focused and well-scoped; avoid unrelated edits.`,
    `2. Add or update unit tests whenever behavior or edge cases change.`,
    `3. Never commit secrets, tokens, or personal credentials.`,
    `4. When editing \`.github/workflows/*\`, declare minimal \`permissions:\` and avoid untrusted \`\${{ github.event.* }}\` interpolation in \`run:\` blocks.`,
    `5. Run ${profile.testCommand} locally and ensure all checks pass before submitting a PR.`,
    ``,
  ].join('\n');
}

/**
 * Generate and optionally write `AGENTS.md` inside `rootDir`.
 * @param {string} rootDir
 * @param {{ write?: boolean, force?: boolean }} [options]
 * @returns {Promise<{ written: boolean, targetPath: string, content: string, profile: Awaited<ReturnType<typeof detectProjectProfile>> }>}
 */
export async function writeAgentsFile(rootDir, options = {}) {
  const resolved = path.resolve(rootDir);
  const profile = await detectProjectProfile(resolved);
  const content = renderAgentsMarkdown(profile);
  const targetPath = path.join(resolved, 'AGENTS.md');

  if (!options.write) {
    return { written: false, targetPath, content, profile };
  }

  if (!options.force && (await exists(targetPath))) {
    throw new Error(`AGENTS.md already exists at ${targetPath}. Pass --force to overwrite.`);
  }

  await fs.writeFile(targetPath, content, 'utf8');
  return { written: true, targetPath, content, profile };
}
