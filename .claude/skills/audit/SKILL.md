---
name: audit
description: Audit the repository for the owner — code health, architecture, fidelity to the Solstice spec, round trip, performance, tests, build and CI, documentation for humans and agents, state of the work — measured on a clean clone, written as a dated report with AUD-nn findings in docs/audits/, then mirrored by GitHub issues. Triggers on "audit", "audite", "nouvel audit", "audit du code", "audit de la doc". For ergonomics and vocabulary, use the skill ux-audit.
---

# Auditing the repository

An audit says where the project stands and what to do next, with
evidence. It changes no code: fixes come later, one PR per finding (skill
`pr-author`). The UX audit has its own skill, `ux-audit`; it shares the
IDs and the publishing steps below. solstice-web has the same two skills:
findings about the embedding (ADR 0006) may concern both repositories.

## Before starting

1. **Ask the owner for the context**, unless they gave it: scope (all
   axes, or code only, or docs only), the stage and the intended users of
   the project, the next priorities, how much to rely on GitHub. Write
   their answer in the report header.
2. Read `docs/audits/README.md`, the previous audits and their _Follow-up_
   table, `docs/OPEN_QUESTIONS.md`, `docs/ROADMAP.md` and its _Carried
   over_ section. An audit reviews the open findings of the earlier ones
   (still open, closed, obsolete) instead of renumbering them.
3. Work on a **fresh clone of `origin/main`**, and name the revision.

## Measured baseline

Run everything and write the figures in a table; a claim without a
measure is an opinion. Redo the previous audit's table, so trends show.

- `npm ci && npm audit`;
- `npm run lint`, `npm run typecheck`;
- `npm test`, then the coverage with
  `npm i --no-save @vitest/coverage-v8@<vitest's version>` and
  `npx vitest run --coverage` (never add it to `package.json` for an
  audit);
- `npm run build` (chunk sizes, raw and gzip), `npm run build:lib`;
- `CI=1 npm run e2e -- --trace off` (time, tests);
- the round trip on every fixture and example (`tests/roundtrip.test.ts`),
  and the load time of the largest example;
- GitHub through `gh api`: PRs (size, review, merge), issues, milestones,
  releases and tags, branch protection, CI durations per job and step
  (`actions/runs`, `actions/runs/{id}/jobs`); say what the proxy did not
  let you read.

## What to look at

- **Fidelity to Solstice** (skills `solstice-format`, `verify-geometry`):
  sample rules of `docs/solstice-format.md` against the sources at the
  commits of its _Sources_ table (clone them read-only outside the
  repository); meshers against Solstice or analytic values; every
  `TODO(verify)` has its entry in `docs/OPEN_QUESTIONS.md`, and the
  reverse.
- **YAML writes** (skill `yaml-roundtrip`): text patches only, byte for
  byte export, shared anchors and aliases.
- **Documentation for humans** (README, `docs/*.md`, `docs/EMBEDDING.md`
  for the host): check every figure, path, command and status against
  the code and a run, not against another doc.
- **Documentation for agents**: every folder of `src/` has its row in the
  _Modules_ table of `docs/ARCHITECTURE.md`; every path in `AGENTS.md`
  and the skills exists; `AGENTS.md` stays short (50 to 80 lines) and
  points to the detail; skills describe what is done today.
- **Architecture**: the dependency direction of the _Modules_ table
  (`geometry/` a leaf, rule 3); the store; the ADRs against the code.
- **Code health**: silent failures, untrusted input (files, folders,
  STL), `any` without a comment (rule 6), duplication, dead code.
  Reproduce each problem.
- **Performance**: meshing and rendering of the largest scenes, caches,
  the bundle size for the standalone app and the library.
- **Tests**: one test per spec rule (rule 4), what only e2e covers, flaky
  steps (a race shows as a CI-only failure).
- **Build and CI**: versions of actions and tools, caches, durations, what
  CI does not check.
- **State of the work**: history, branch and PR size, issues, the order of
  the roadmap, releases.
- **Rules of `AGENTS.md`**: each one, against the code.

## Findings

Each finding has:

- an ID, continuing this repository's series (`docs/audits/README.md`
  says where it starts); one ID names one finding for good;
- a title, then `· Severity · Area · Effort` in its heading:
  - **High**: a wrong scene, lost or altered user text, or blocks the
    intended use;
  - **Medium**: a cost, risk or debt that will grow;
  - **Low**: polish;
  - effort S (hours), M (a day or two), L (more);
- the evidence: `file:line`, a measure, or a minimal repro (input, output,
  expected);
- a recommendation precise enough to start a PR, and the test that will
  prove the fix.

## Report

`docs/audits/YYYY-MM-DD-audit.md`, in English, with these sections:

1. header: date, audited revision, scope, context given by the owner;
   then two lines on the file being the source of truth;
2. _Summary_: a table axis / verdict / main findings, then the top three
   actions;
3. _Method and measured baseline_: the machine, the tables;
4. _Findings_, grouped by severity;
5. _Strengths to keep_: what a later change must not lose;
6. _Follow-up_: ID, severity, roadmap slot, issue.

Add the audit's row to the table of `docs/audits/README.md`, and the first
free ID of the next audit. `docs/` is not formatted by Prettier: wrap
lines by hand near 76 columns.

## Publishing

1. Open a docs-only PR with the report and the README row. Show the owner
   the summary in their language. Wait for their go-ahead before creating
   anything on GitHub.
2. Milestone _Audit YYYY-MM-DD_ (_UX audit YYYY-MM-DD_ for a UX audit).
3. One issue per finding, in the milestone: title `[AUD-nn] <title>`, a
   label (`bug`, `enhancement`, `documentation`, `accessibility`…), and a
   body that starts with "Mirror of **AUD-nn** in `docs/audits/<file>`
   (severity …). The file is the source of truth: close this issue from a
   commit or PR that names AUD-nn.", with the path as a link to the file on
   `main` (as in solstice-web's issues), then the finding's text.
4. Fill the _Follow-up_ table with the issue numbers and the roadmap slot
   agreed with the owner; add the slots to `docs/ROADMAP.md`. Push these
   to the **same** report PR before it is merged, so the file and its
   issues land together.
5. Report to the owner: the findings by urgency, and what only they can
   do (repository settings, releases, contacts upstream).
