# codex-oss-kit

[![CI](https://github.com/wdlfa666888/codex-oss-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/wdlfa666888/codex-oss-kit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >=20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)

Zero-dependency CLI & GitHub Action toolkit built for open-source maintainers and **OpenAI Codex** maintenance workflows.

## Why `codex-oss-kit`?

Open-source maintainers spend hours every week triaging incoming pull requests, checking GitHub Actions workflows for supply-chain risks, assembling release notes, and keeping contributor/agent instructions (`AGENTS.md`) current. `codex-oss-kit` automates these routine checks locally and in CI with **zero runtime dependencies** (pure Node.js `>=20` ESM).

## Features

1. **`triage` — Deterministic PR Risk Triage**
   - Parses unified git diffs and scores risk (`low` / `medium` / `high`) across workflow edits, security-sensitive paths (`auth`, `crypto`, `token`, `permission`), dependency lockfiles, diff size, and missing test updates.
   - Emits a structured JSON report or Markdown checklist ready for PR comments and Codex review sessions.
2. **`audit-actions` — GitHub Actions Security Auditor**
   - Scans `.github/workflows/*.yml` for `pull_request_target` + untrusted PR head checkouts, `${{ github.event.* }}` script injection in `run:` blocks, hardcoded tokens, `permissions: write-all`, missing top-level `permissions:`, and mutable `@main` / `@master` action refs.
3. **`release-notes` — Conventional Commit Release Notes**
   - Parses Conventional Commits (`feat`, `fix`, `security`, `perf`, `refactor`, `docs`, `ci`, plus `!` / `BREAKING CHANGE:`) into Keep-a-Changelog Markdown.
4. **`init-agents` — Codex `AGENTS.md` Scaffolding**
   - Detects Node.js, Python, Rust, Go, workflows, and `SECURITY.md` in a repository and generates a tailored `AGENTS.md` for OpenAI Codex and contributors.

## Quick Start

### CLI Usage

```bash
# 1. Audit all GitHub Actions workflows in the current repo
node bin/codex-oss-kit.mjs audit-actions . --fail-on medium

# 2. Triage a PR diff file (or pipe `git diff origin/main...HEAD`)
node bin/codex-oss-kit.mjs triage --file pr.diff

# 3. Generate release notes from commit subjects
git log v0.1.0..HEAD --pretty=format:%s | node bin/codex-oss-kit.mjs release-notes --version 0.2.0

# 4. Scaffold an AGENTS.md file for Codex workflows
node bin/codex-oss-kit.mjs init-agents . --write
```

### GitHub Action Usage

Add `codex-oss-kit` directly in `.github/workflows/oss-audit.yml`:

```yaml
name: OSS Maintainer Guard

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - uses: wdlfa666888/codex-oss-kit@v0.1.0
        with:
          mode: audit-actions
          fail-on: high
```

## Using with OpenAI Codex

This repository dogfoods its own [`AGENTS.md`](./AGENTS.md) so Codex agents and human contributors share the same engineering invariants and verification commands (`npm test` and `npm run self-audit`).

## Development & Verification

```bash
npm test
npm run self-audit
```

## Contributing & Security

- Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md).
- To report a security issue, please follow [SECURITY.md](./SECURITY.md).

## License

[MIT](./LICENSE) © 2026 XS Wang
