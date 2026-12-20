# Audits

Periodic audits of the repository, of two kinds:

- **audit** (skill `audit`): fidelity to the Solstice spec, round trip,
  architecture, code health and performance, tests, build and CI,
  documentation, state of the work; `YYYY-MM-DD-audit.md`;
- **UX audit** (skill `ux-audit`): ergonomics, vocabulary, consistency,
  simplicity, accessibility, and documentation fitted to the intended
  users; `YYYY-MM-DD-ux-audit.md`, screenshots in `images/`.

Each audit is a dated file whose findings have IDs (`AUD-nn`), are
mirrored by GitHub issues in a milestone of the same name, and are closed
by the commits or PRs that name them. The files stay the source of truth
if the project leaves GitHub.

IDs belong to this repository (solstice-web has its own series) and
continue from one audit to the next, whatever its kind, so that an ID
names one finding for good. The first audit starts at `AUD-01`. A later
audit reviews the open findings of the earlier ones rather than
renumbering them. The next audit starts at `AUD-10`.

| Audit | Revision | Findings |
| --- | --- | --- |
| [UX audit 2026-12-16](2026-12-16-ux-audit.md) (a user's notes) | `50618dc` | AUD-01 to AUD-09 |
