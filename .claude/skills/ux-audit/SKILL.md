---
name: ux-audit
description: Audit the user experience for the owner — ergonomics, vocabulary, consistency, simplicity, accessibility, and documentation fitted to the intended users — by walking through their tasks in the production build, standalone and embedded, written as a dated report with AUD-nn findings in docs/audits/. Triggers on "audit UX", "audit ergonomie", "audit de l'interface", "UX". For code, spec fidelity and docs accuracy, use the skill audit.
---

# Auditing the user experience

A UX audit looks at the app as its users meet it: can they do their
tasks, do they understand what they see, and does the documentation speak
at their level? It changes no code. It shares the IDs, the report layout
and the publishing steps of the skill `audit`; read that skill first.

## Before starting

1. **Ask the owner who the users are**, unless the context says so, and
   write it in the report header. The default (owner's decision,
   eguillot/solstice-web#59): researchers, engineers and students in
   concentrated solar power, who know the physics but not necessarily
   Solstice's command line, its scene format or YAML. Ask which tasks
   matter most.
2. Read the README, `docs/ROADMAP.md` (what is done, what is not yet:
   judge only what is there), `docs/EMBEDDING.md` and the previous UX
   audits. Keep `docs/solstice-format.md` and Solstice's manual pages at
   hand: their words are the reference.
3. Build the production app (`npm run build && npm run preview`), as users
   get it. The app will also run inside solstice-web (ADR 0006): look at
   it at the sizes of its layouts (`src/ui/layout.ts`), and compare its
   words with solstice-web's.

## Walk through the tasks

Drive the app with Playwright on `npm run preview`, from a throwaway
script outside `src/` and `tests/` (Vitest would run it there), deleted
afterwards and never committed. Take screenshots at 1440×900 and in a
compact layout (375×812). Use `deviceScaleFactor: 2` for those that go in
the report. Count the steps, note each hesitation, wrong turn or unclear
message, and time the waits. Core tasks, adapted to the owner's answer:

1. open the built-in example, then one's own scene with its STL files
   (files, folder, drag and drop), and understand what is shown;
2. find an entity in the tree and in 3D, and see its parameters;
3. read the diagnostics and fix a YAML or spec error;
4. edit a parameter through a form, through the YAML pane, undo and redo;
5. edit a value shared by an alias (the alias policy);
6. export, and check that only the edit changed;
7. recover from what goes wrong: invalid YAML, a missing STL, an
   unsupported shape, a very large scene.

Also do each task with the keyboard only, and read the accessibility tree
(`await page.locator('body').ariaSnapshot()`).

## What to look at

- **Ergonomics**: steps per task, discoverability, defaults, feedback,
  whether every diagnostic says what to do next.
- **Vocabulary**: one word for one thing across the UI, the docs and
  Solstice's manual pages. Prefer Solstice's own keys and terms (rule 2:
  never rename a Solstice field or suggest a meaning it does not have).
  Every quantity has its unit. No jargon of the app's own without an
  explanation. The same words as solstice-web, which will host the app.
- **Consistency**: labels and their order, verbs, number formats and
  units, colours, the style of diagnostics, the layouts against each
  other.
- **Simplicity**: what a first-time user needs on screen, what can wait,
  what is shown twice.
- **Accessibility**: labels and names, focus order, contrast, targets on
  touch screens, motion.
- **Documentation for the intended users**: the README and the in-app
  help (tooltips, links to the spec) tell a newcomer how to start; each
  UI term they use exists in the UI under the same name; screenshots
  match the current build. Where users need a guide that does not exist,
  that is a finding.

## Findings and report

Findings follow the skill `audit` (ID series, heading, evidence,
recommendation), with severities read for users:

- **High**: a user gets a wrong scene or loses text, misreads what is
  shown, or cannot finish a core task;
- **Medium**: a core task is slowed or confusing, or a term is
  inconsistent where it matters;
- **Low**: polish.

The evidence is the task, its steps and a screenshot, or the exact text.
For a vocabulary finding, give the current words and the one you propose.

Report: `docs/audits/YYYY-MM-DD-ux-audit.md`, sections as in the skill
`audit`, plus a _Tasks_ table (task, steps, time, blockers) after the
summary, and a _Vocabulary_ table (UI / docs / Solstice / solstice-web /
proposed) before _Strengths to keep_. Report screenshots go in
`docs/audits/images/` (the first UX audit creates it), few and cropped to
what they show. Publish as in
the skill `audit`, in the milestone _UX audit YYYY-MM-DD_.
