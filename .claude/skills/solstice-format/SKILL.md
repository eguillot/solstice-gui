---
name: solstice-format
description: Use when parsing, validating or interpreting Solstice YAML semantics (shapes, clips, materials, entities, templates, pivots, anchors, transforms, sun) — in src/model, src/schema, src/geometry or src/scene. Ensures every rule is grounded in docs/solstice-format.md and tested.
---

# Working with the Solstice format

1. **Read `docs/solstice-format.md` first**, at least the section you touch
   and the *Divergences* table. It was checked against the man page *and* the
   reference parser; the code wins over the man page.
2. **Never invent** a field, alias, default or bound. If the doc does not say,
   look at the upstream sources (clone `https://gitlab.com/meso-star/solstice`
   into a scratch dir; parser in `src/parser/solparser*.c`, test inputs in
   `src/parser/yaml/test_ok_*.yaml` / `test_ko_0.yaml`). If still unclear:
   - add a question to `docs/OPEN_QUESTIONS.md` (next `Qn`),
   - write `// TODO(verify): Qn — <short question>` at the code site,
   - pick the least surprising behaviour and say so in the doc.
3. **Cite the spec** next to each rule: `// spec: solstice-format.md#cylinder`.
4. **One test per rule**: valid boundary, invalid boundary, missing required
   field, default value applied. Use small inline YAML strings.
5. Remember the traps:
   - YAML **1.1** (`parseDocument(text, { version: '1.1' })`).
   - Entity payload is optional; `primary` required iff `geometry`.
   - `self` is a reserved entity name and an identifier prefix in templates.
   - Transform is `p' = Rx·Ry·Rz·p + T` (code), not the man page formula (Q1).
   - Z up; quadric clips live in the local {X,Y} plane.
   - Templates/spectra are only parsed by Solstice when referenced → our
     diagnostics on unreferenced ones are warnings.
6. If you learn something new and verified, update `solstice-format.md` and
   move the question to *Resolved* in `OPEN_QUESTIONS.md`.
