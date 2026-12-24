# Contributing

Thanks for helping! Issues with a **minimal YAML** reproducing the problem are
the most useful contribution.

## Setup

```sh
npm install
npm run dev
```

Before pushing, run everything CI runs:

```sh
npm run lint && npm run typecheck && npm test && npm run build
```

## Branches and commits

- Branch from `main`: `feat/<topic>`, `fix/<topic>`, `docs/<topic>`, `chore/<topic>`.
- [Conventional Commits](https://www.conventionalcommits.org/):
  `feat: add parabol mesher`, `fix(yaml): keep CRLF on export`, `docs: …`,
  `test: …`, `refactor: …`, `chore: …`, `ci: …` (workflows, Dependabot).
  One logical change per commit.
- Open a PR to `main` using the template; CI must be green.

## Ground rules

- The YAML **source text** is the source of truth; export never
  re-serialises (ADR 0002, `.claude/skills/yaml-roundtrip`).
- Every Solstice rule cites [`docs/solstice-format.md`](docs/solstice-format.md)
  and has a test. Unsure? Add to [`docs/OPEN_QUESTIONS.md`](docs/OPEN_QUESTIONS.md)
  and write `TODO(verify): Qn` rather than guessing.
- New runtime dependency → an ADR in `docs/decisions/`.
- TypeScript strict, no unjustified `any`.
- Never commit private scenes; keep them in `local/` (git-ignored).

## Tests

- `npm test` runs Vitest once; `npm run test:watch` in watch mode.
- Every YAML file in `tests/fixtures/` and `examples/` is automatically
  checked for byte-for-byte round trip. The examples double as fixtures (no
  copies to keep in sync). Both folders are excluded from Prettier and
  EditorConfig fixes on purpose: do not reformat them.
- `npm run e2e` runs the Playwright smoke tests against a production build.
- `npm run bench` measures the editor on a heliostat field (after
  `npm run build`): `npm run bench -- --heliostats 1000 --facets 30`, or your
  own scenes (`npm run bench -- local/plant.yaml`), and `--gpu` to use the
  graphics card. Where `npx playwright install` does not work (macOS 13), add
  `--channel chrome` to use the installed Chrome. Compare figures made on the
  same machine and browser. Options: `scripts/bench-fields.mjs`.

## Adding a shape

Follow [`.claude/skills/add-shape/SKILL.md`](.claude/skills/add-shape/SKILL.md):
spec section → parameter schema → pure mesher → tests (counts, bounds,
analytic checks) → scene registration → form → fixture → roadmap box.
