# Changelog

All notable changes to `codex-oss-kit` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-17

### Features
- **cli**: Add zero-dependency `codex-oss-kit` CLI (`triage`, `audit-actions`, `release-notes`, `init-agents`).
- **triage**: Analyze unified diffs for workflow changes, security-sensitive paths, dependency updates, diff size, and test coverage gaps.
- **audit-actions**: Detect `pull_request_target` checkouts, `${{ github.event.* }}` script injection, hardcoded secrets, broad/missing `permissions`, and mutable `@main`/`@master` refs.
- **release-notes**: Convert Conventional Commits into Keep-a-Changelog Markdown sections.
- **init-agents**: Auto-detect repository stacks and scaffold `AGENTS.md` for OpenAI Codex workflows.
- **action**: Add reusable composite `action.yml` with `$GITHUB_STEP_SUMMARY` integration.

### CI & Tooling
- Add GitHub Actions CI matrix across Node.js 20 and 22 with `npm test` and `npm run self-audit`.
