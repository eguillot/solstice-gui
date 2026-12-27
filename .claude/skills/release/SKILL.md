---
name: release
description: Cut a version of solstice-gui — move the Unreleased CHANGELOG entries into a version section, set the package version, and have the owner run the Release workflow that tags the commit and publishes the GitHub release with the library archive. Triggers on "release", "version", "nouvelle version", "tag".
---

# Cutting a release

Versions are SemVer, `X.Y.Z` only (no pre-release). While the project is 0.x, a new feature, a change to
the embedding API (`docs/EMBEDDING.md`) or another visible behaviour bumps
the minor version; a fix alone bumps the patch. Hosts pin a version and
its checksum, so say in the notes what they must change.

## In a pull request

1. `CHANGELOG.md`: put a `## [X.Y.Z] — YYYY-MM-DD` heading under
   `## [Unreleased]`, so the existing entries move to the version and
   _Unreleased_ is left empty. At the end of the file, point
   `[Unreleased]` at `compare/vX.Y.Z...HEAD` and add
   `[X.Y.Z]: …/compare/v<previous>...vX.Y.Z`.
2. `npm version X.Y.Z --no-git-tag-version` (`package.json` and the lock
   file; the Release workflow checks it).
3. Check the notes: `scripts/release-notes.sh X.Y.Z` prints the section
   and fails if it is missing or empty.
4. Commit as `chore: release X.Y.Z`.

## After the merge

Tags and releases are created by the **Release** workflow
(`.github/workflows/release.yml`, _Actions → Release → Run workflow_,
inputs `version` and `ref`), not by hand and not by an agent session, which
may not be allowed to push tags or edit releases. Ask the owner to run it.
It refuses a version other than `X.Y.Z` (no pre-release), an existing tag,
a `package.json` version that differs from the input, and a missing
CHANGELOG section. A `build` job with a read-only token runs the checks and
packs the archive; a `publish` job, which installs nothing, adds the
archive's commit and SHA-256 to the notes and publishes the release once
both files are attached, which creates the tag. If a run fails, the
workflow header says what to clean up.

Then check the release: its page opens with the CHANGELOG section, then
_Library build_; download both files with the snippet of
`docs/EMBEDDING.md` ("Releases") and run `sha256sum -c`; rebuilding from
the tagged commit (`npm ci && npm run build:lib && scripts/pack-lib.sh
X.Y.Z`) gives the same SHA-256. Tell solstice-web's integration issue or PR
about the new version.

An older version is tagged with its full commit SHA as `ref`; the workflow
marks a release _Latest_ only when it is the highest version.
