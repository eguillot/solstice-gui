# ADR 0004 — Playwright for browser smoke tests

**Status:** accepted (2026-12)

## Context
Unit tests cover parsing, model and meshers in Node, but not the assembled
app: file opening, the lazily loaded 3D view, selection and download. These
broke silently once already during development (a failing build served stale
files).

## Decision
Add `@playwright/test` (dev dependency, pinned) with a few smoke tests in
`e2e/` run against the production build (`vite preview`), in Chromium with
software WebGL (SwiftShader) so they run on CI machines without a GPU.
Traces are off by default.

## Consequences
- CI installs Chromium (`npx playwright install --with-deps chromium`): about
  a minute more per run.
- Keep the suite small (smoke level): behaviour belongs in Vitest tests.
- Pixel comparisons are out of scope: software rendering differs across machines.
