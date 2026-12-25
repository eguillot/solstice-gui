# Agent guide — solstice-gui

## Project in five lines

solstice-gui is a static web app (no backend) to view and edit the YAML scene
files of [Solstice](https://gitlab.com/meso-star/solstice), Méso-Star's solar
concentrator simulator. It loads a YAML file, shows the entity tree and the 3D
geometry, and edits it through validated forms or as text while
exporting a YAML **identical to the original except for the edited spans**.

## Commands

```sh
npm install         # install
npm run dev         # dev server (http://localhost:5173)
npm test            # Vitest, once
npm run e2e         # Playwright smoke tests (builds first)
npm run lint        # ESLint + Prettier check
npm run typecheck   # tsc --noEmit
npm run build       # production build in dist/
npm run build:lib   # library build in dist/lib/ (EMBEDDING.md)
npm run format      # Prettier write
```

## Where to look

- Modules and their dependencies: _Modules_ in `docs/ARCHITECTURE.md`.
  Tests and fixtures in `tests/`, demo scenes in `examples/`, private
  scenes in `local/` (rule 10).
- Start with the format, `docs/solstice-format.md`; doubts: `docs/OPEN_QUESTIONS.md`;
  why: `docs/decisions/` (ADRs); plan: `docs/ROADMAP.md`; host page:
  `docs/EMBEDDING.md`; real installations: `docs/PLANTS.md`; audits: `docs/audits/`.

## Rules

1. **Source of truth = the YAML source text + its `yaml` Document.** Model,
   diagnostics and the 3D scene are derived. Never export via `doc.toJS()`
   or `doc.toString()`; edits are text patches (ADR 0002).
2. **The Solstice spec decides.** Every rule cites `docs/solstice-format.md`.
   Never invent or relabel a field, a quantity or a default. When unsure,
   add an entry to `docs/OPEN_QUESTIONS.md` and a `TODO(verify): <id>` in the code.
3. **Meshers are pure**: params in, typed arrays out, no React/three scene objects.
4. **One test per spec rule** (bounds, required fields, defaults).
5. **No new dependency without an ADR** in `docs/decisions/`.
6. TypeScript strict; no `any` without a justifying comment.
7. Coordinates are Solstice's: right-handed, **Z up**.
8. Tick the matching box in `docs/ROADMAP.md` when a feature lands.
9. Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`, `ci:`).
10. Never commit user scenes: put them in `local/` (git-ignored).

## Definition of done

- `npm run lint && npm run typecheck && npm test && npm run build` all green.
- Docs updated (spec section, architecture, roadmap box, open questions, `CHANGELOG.md`).
- New feature → a fixture or example; the round trip passes for every fixture.

## Skills (`.claude/skills/`)

| Skill             | Use when                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------ |
| `solstice-format` | touching parsing, validation, model, meshers — anything that interprets Solstice semantics |
| `add-shape`       | adding or completing a shape (schema → mesher → tests → scene → form → fixture)            |
| `yaml-roundtrip`  | any change in `src/yaml/` or `src/edit/`, or anything that writes YAML                     |
| `verify-geometry` | checking a mesher or transform against Solstice or analytic references                     |
| `pr-author`       | your own topic or PR: "go <topic>", the owner's review, optional points                    |
| `pr-review`       | reviewing someone else's pull request for the owner (`PrN`, `check`, `revérifie`)          |
| `audit`           | auditing code, spec fidelity, docs and state of the work                                   |
| `ux-audit`        | auditing ergonomics, vocabulary, consistency and user documentation                        |
| `release`         | cutting a version: CHANGELOG section, `package.json`, the Release workflow                 |

## Working here

- **One branch and one PR per topic.** Write the body from
  `.github/pull_request_template.md`. The owner reviews and merges: never
  merge, never push to `main`, never force-push. If a PR branch is behind,
  merge `main` into it. A stacked PR names its base and the merge order.
- **"go", "PrN", "check", "revérifie"**: skill `pr-author` on your own
  topic or PR (it says which PR is yours), `pr-review` on anyone else's.
- **Language.** The owner may write in French: answer them in their
  language. The repository (code, docs, commits, PR text) stays in English.
