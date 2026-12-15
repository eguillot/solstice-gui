---
name: pr-author
description: Work as the author of a feature or fix for the owner — "go <topic>" from the roadmap to an open PR, then handling the owner's review on your own PR, and optional points. Triggers on "go", "go <topic>", and on "PrN", "check", "revérifie" when the PR is yours (section Which PR is yours). On anyone else's PR, those words mean reviewing it (skill pr-review). "suite" / "quelle suite ?" is not a trigger: answer with the next roadmap item and wait for "go".
---

# Authoring a change

The rules for branches and PRs are in `AGENTS.md` (_Working here_): one
branch and one PR per topic, the owner merges, never push to `main` or
force-push.

## "go <topic>" (or "go" alone)

1. Take the matching item, or else the next unticked one, in
   `docs/ROADMAP.md`. Read the item first, and the _Carried over_ section
   for the files you will touch.
2. Start a new branch from an up-to-date `main`.
3. Follow the _Definition of done_ in `AGENTS.md`. Also run
   `npm run build:lib` when `src/`, `vite.config.ts` or `scripts/` change,
   and `CI=1 npm run e2e -- --trace off` for UI work.
4. Check UI changes on a screenshot, not only in tests.
5. Open the PR from `.github/pull_request_template.md`, and report to the
   owner in their language.

## Which PR is yours

GitHub can't tell: agents push with the owner's token, so every PR's author
is the owner. A PR is yours if you opened it, or if its head branch is your
session's development branch. Commits you add to a PR at the owner's request
do not make it yours: asked to check it, review it (skill `pr-review`) and
say which commits are your own. If in doubt, ask the owner.

## "suite"

"suite" or "quelle suite ?" is a question, not a go: name the next roadmap
item (and anything waiting on the owner), then wait for "go".

## "PrN", "check", "revérifie" on your own PR

They mean: handle its review. Read the PR's comments, its CI check runs on
the head SHA and `mergeable_state`, and act on them.

## The owner's review

It is a PR comment from the owner's account, signed "🤖 Analysis and text:
Claude. Reviewed by @eguillot." To answer it:

- do the small asks;
- turn each example the review quotes into a test;
- answer each numbered point on the PR, naming the commit;
- once every point is answered, ask the owner to check again.

## Optional points

A nit or a point marked "(optional)" never starts a push on its own; it
goes with the next push. If it waits for another PR, add it to _Carried
over_ in `docs/ROADMAP.md`, naming the source PR and the file. Before you
touch a file, read that section, and remove an entry once it lands.
