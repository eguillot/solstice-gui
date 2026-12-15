# Agent guide — solstice-gui

## Project in five lines

solstice-gui is a static web app (no backend) to view and edit the YAML scene
files of [Solstice](https://gitlab.com/meso-star/solstice), Méso-Star's solar
concentrator simulator. It loads a YAML file, shows the entity tree and the 3D
geometry, and (later) edits parameters through validated forms while
exporting a YAML **identical to the original except for the edited spans**.
Docs live in [`docs/`](docs/): start with `solstice-format.md` and `ARCHITECTURE.md`.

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

## Map

| Path            | Purpose                                                          |
| --------------- | ---------------------------------------------------------------- |
| `src/io/`       | file/folder loading, relative STL/PPM path resolution            |
| `src/yaml/`     | YAML 1.1 parsing, node lookup, alias index, text patches, export |
| `src/model/`    | read-only typed view + outline tree derived from the Document    |
| `src/schema/`   | declarative parameter definitions → validation + forms           |
| `src/geometry/` | pure meshers, 2D clipping, transforms, pivot solver (no React)   |
| `src/scene/`    | three.js scene built from the model                              |
| `src/edit/`     | undoable commands producing text patches                         |
| `src/ui/`       | React components                                                 |
| `src/app/`      | composition root, Zustand store                                  |
| `tests/`        | Vitest tests; `tests/fixtures/` YAML + STL samples               |
| `examples/`     | commented demo scenes                                            |
| `docs/`         | spec, architecture, roadmap, ADRs, open questions                |

## Rules

1. **Source of truth = the YAML source text + its `yaml` Document.** Model,
   diagnostics and the 3D scene are derived. Never export via `doc.toJS()`
   or `doc.toString()`; edits are text patches (ADR 0002).
2. **The Solstice spec decides.** Every rule cites `docs/solstice-format.md`.
   Never invent a field or a default. When unsure, add an entry to
   `docs/OPEN_QUESTIONS.md` and write `TODO(verify): <question id>` in the code.
3. **Meshers are pure**: params in, typed arrays out, no React/three scene objects.
4. **One test per spec rule** (bounds, required fields, defaults).
5. **No new dependency without an ADR** in `docs/decisions/`.
6. TypeScript strict; no `any` without a justifying comment.
7. Coordinates are Solstice's: right-handed, **Z up**.
8. Tick the matching box in `docs/ROADMAP.md` when a feature lands.
9. Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`).
10. Never commit user scenes: put them in `local/` (git-ignored).

## Definition of done

- `npm run lint && npm run typecheck && npm test && npm run build` all green.
- Docs updated (spec section, architecture, roadmap box, open questions).
- New feature → a fixture or example exercising it.
- Round-trip test still passes for every fixture.

## Skills (`.claude/skills/`)

| Skill             | Use when                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------ |
| `solstice-format` | touching parsing, validation, model, meshers — anything that interprets Solstice semantics |
| `add-shape`       | adding or completing a shape (schema → mesher → tests → scene → form → fixture)            |
| `yaml-roundtrip`  | any change in `src/yaml/` or `src/edit/`, or anything that writes YAML                     |
| `verify-geometry` | checking a mesher or transform against Solstice or analytic references                     |
| `pr-review`       | reviewing someone else's pull request for the owner (`PrN`, `check`, `revérifie`)          |

## Working here

- **One branch and one PR per topic.** Write the body from
  `.github/pull_request_template.md`. The owner reviews and merges: never
  merge, never push to `main`, never force-push. If a PR branch is behind,
  merge `main` into it. A stacked PR names its base and the merge order.
- **"go <topic>"** (or "go" alone) asks for the next feature:
  - take the matching item, or else the next unticked one, in
    `docs/ROADMAP.md`;
  - start a new branch from an up-to-date `main`;
  - follow the _Definition of done_. Also run `npm run build:lib` when
    `src/`, `vite.config.ts` or `scripts/` change, and
    `CI=1 npm run e2e -- --trace off` for UI work;
  - check UI changes on a screenshot, not only in tests;
  - open the PR from the template, and report to the owner in their language.
- **"PrN", "check", "revérifie" depend on whose PR it is.**
  - On a PR you opened or are the author of, they mean: handle its review.
  - On anyone else's PR, they mean: review it (skill `pr-review`).
- **The owner's review.** It is a PR comment from the owner's account,
  signed "🤖 Analysis and text: Claude. Reviewed by @eguillot.". To answer
  it:
  - do the small asks;
  - turn each example the review quotes into a test;
  - answer each numbered point on the PR, naming the commit;
  - once every point is answered, ask the owner to check again.
- **Optional points.** A nit or a point marked "(optional)" never starts
  a push on its own; it goes with the next push. If it waits for another
  PR, add it to _Carried over_ in `docs/ROADMAP.md`, naming the source PR
  and the file. Before you touch a file, read that section, and remove an
  entry once it lands.
- **Language.** The owner may write in French: answer them in their
  language. The repository (code, docs, commits, PR text) stays in English.
