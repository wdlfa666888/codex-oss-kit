# AGENTS.md — codex-oss-kit

Instructions for coding agents (including OpenAI Codex) and contributors working in this repository.

## Project Architecture
- `bin/codex-oss-kit.mjs` — CLI entrypoint (`triage`, `audit-actions`, `release-notes`, `init-agents`).
- `src/triage.mjs` — Unified diff parser, deterministic risk scorer, and PR checklist formatter.
- `src/audit-actions.mjs` — Static security & supply-chain analyzer for `.github/workflows/*.yml`.
- `src/release-notes.mjs` — Conventional Commits parser and Keep-a-Changelog formatter.
- `src/init-agents.mjs` — Repository stack detector and `AGENTS.md` generator.
- `action.yml` — Composite GitHub Action wrapper writing summaries to `$GITHUB_STEP_SUMMARY`.
- `tests/codex-oss-kit.test.mjs` — Unit and CLI tests using `node:test` and `node:assert/strict`.

## Engineering & Security Rules
1. Keep the package strictly **zero-dependency** (Node.js `>=20` built-in ESM modules only).
2. Add or update unit tests in `tests/codex-oss-kit.test.mjs` for every behavior change or bug fix.
3. Never commit secrets, credentials, or personal tokens.
4. When editing `.github/workflows/*`, declare explicit minimal `permissions:` and avoid interpolating untrusted `${{ github.event.* }}` expressions inside `run:` scripts.
5. Run both verification commands before opening a PR:
   - `npm test`
   - `npm run self-audit`
