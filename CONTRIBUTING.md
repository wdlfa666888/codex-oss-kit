# Contributing to codex-oss-kit

Thank you for helping improve `codex-oss-kit`!

## Guidelines

1. **Zero external dependencies**: Keep all code compatible with Node.js `>=20` using built-in modules only.
2. **Tests required**: Add or update tests in `tests/codex-oss-kit.test.mjs` for every bug fix or feature.
3. **Verify locally** before submitting a pull request:
   ```bash
   npm test
   npm run self-audit
   ```
4. **Conventional Commits**: Use prefixes such as `feat:`, `fix:`, `security:`, `docs:`, `ci:`, or `refactor:` so `release-notes` can categorize changes automatically.
