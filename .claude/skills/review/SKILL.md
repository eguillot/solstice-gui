---
name: review
description: Review a pull request for the owner (commands "PrN", "Check prN", "check") — what to read, what to verify against the Solstice spec and sources, how to post the review. Not for answering reviews on your own PR (see AGENTS.md, Working here).
---

# Reviewing a pull request

## Conventions (set by the owner)

- Never approve, merge or push to a PR under review: comments only. Fixes
  are the author's.
- No question for the owner → post the review directly as a PR comment
  (`gh api repos/{owner}/{repo}/issues/{n}/comments`), in English, ending
  with "🤖 Analysis and text: Claude. Reviewed by @eguillot." and the
  generated-by footer. A question for the owner → ask them first, in their
  language, and post nothing.
- Report to the owner in their language: verdict first, then what was
  found, then what is left to them.
- Commands: "PrN" reviews PR N, or reads what changed since the last
  review. "check" / "Check prN" gives the state: CI, mergeability, new
  commits or comments.
- Classify every point: a bug or a lost rule (fix before merging), worth
  knowing (owner decides), nit (can wait for the next push). Say which ones
  you would fix before merging.

## What to read

- The PR body, its commits and the **net diff** against its base
  (`git diff origin/main...<branch>`). A commit reverted inside the PR is
  not part of it. A stacked PR (base = another PR's branch) is read against
  that base.
- CI check runs on the head SHA (`check`, `e2e`), and `mergeable_state`.
- On a re-review, only the new commits, plus a check that each earlier
  point was answered.
- Run what the PR touches when you can, and say what you did not run:
  - always: `npm run lint && npm run typecheck && npm test && npm run build`;
  - UI work: `npm run e2e -- --trace off`;
  - anything under `src/app/`, `vite.config.ts` or `scripts/`:
    `npm run build:lib`.

## What to verify (each has found real problems)

- **Solstice semantics** (skill `solstice-format`): every rule cites
  `docs/solstice-format.md`; a claim about Solstice is checked against the
  source named in its _Sources_ table (man pages, parser, solstice-anim,
  rsys), never from memory. A doubt is an entry in `docs/OPEN_QUESTIONS.md`
  and a `TODO(verify)`, not a guess.
- **YAML writes** (skill `yaml-roundtrip`): text patches only, unedited
  files export byte for byte, an edit changes only its span; shared nodes
  (anchors, aliases) follow the alias policy. Try the edge cases: flow
  mappings, quoted and plain scalars, comments next to the edit.
- **Geometry** (skill `verify-geometry`): tests against an OBJ dump or
  analytic values, not against the code's own output.
- **Embedding** (`docs/EMBEDDING.md`, ADR 0006): no module-level state, no
  global (`window`, `localStorage`, `location`) unless an option allows it,
  CSS under `.solstice-gui`, sizes from the container; the host page test
  (`e2e/host.spec.ts`) still passes on the library build.
- **Docs that move or shrink**: diff the old and new text rule by rule and
  row by row. Name what was lost, not just what moved. Every path a doc
  points to exists on the branch.
- **Order between open PRs**: a doc that describes behaviour from an
  unmerged PR should be merged after it; two PRs ticking the same
  `docs/ROADMAP.md` section conflict there.
- The rules of `AGENTS.md`: ADR for a new dependency, ROADMAP box, a
  fixture or example for new behaviour, Conventional Commits.

## Before posting

Check what each point relies on (run the test, grep the file, read the
source); write "I did not run X" when something was not run.
