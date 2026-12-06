# ADR 0001 — Static web application

**Status:** accepted (2026-12)

## Context
Users are engineers who hand-write Solstice scenes, often confidential plant
layouts. They need a viewer/editor that is trivial to start and never uploads
files.

## Decision
A 100 % static single-page app (no backend), deployable on GitHub Pages and
runnable locally with `npm run dev` / `npm run preview`. Files are read with
the File API (picker, drag & drop, File System Access API where available).

## Consequences
- No server-side Solstice validation: the format rules are re-implemented in
  TypeScript from `docs/solstice-format.md`.
- Relative STL/PPM paths need the user to grant access to a folder.
- Deployed to <https://eguillot.github.io/solstice-gui/> by
  `.github/workflows/deploy.yml` once CI has passed on `main` (public
  repository), deploying exactly the commit CI validated.
