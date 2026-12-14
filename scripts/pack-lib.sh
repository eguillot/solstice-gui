#!/usr/bin/env bash
# Packs dist/lib (npm run build:lib) as a release archive (docs/EMBEDDING.md,
# "Releases"): solstice-gui-<version>.tar.gz with a solstice-gui/ folder
# holding the library, LICENSE and BUILD.json, plus its .sha256 file.
# Usage: scripts/pack-lib.sh <version> [out-dir]
set -euo pipefail
version="${1:?usage: scripts/pack-lib.sh <version> [out-dir]}"
out="${2:-dist/release}"
test -f dist/lib/solstice-gui.js || { echo "dist/lib missing: run npm run build:lib" >&2; exit 1; }
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/solstice-gui" "$out"
cp -R dist/lib/. "$stage/solstice-gui/"
cp LICENSE "$stage/solstice-gui/LICENSE"
commit="$(git rev-parse HEAD)"
# GPL-3.0: the corresponding source is the repository at that commit.
printf '{\n  "version": "%s",\n  "commit": "%s",\n  "source": "%s"\n}\n' \
  "$version" "$commit" "https://github.com/eguillot/solstice-gui/tree/$commit" \
  > "$stage/solstice-gui/BUILD.json"
name="solstice-gui-$version.tar.gz"
# Sorted names and fixed owner and dates: the same input gives the same archive.
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime='1970-01-01' \
  -C "$stage" -cf - solstice-gui | gzip -n > "$out/$name"
(cd "$out" && sha256sum "$name" > "$name.sha256")
echo "$out/$name"
