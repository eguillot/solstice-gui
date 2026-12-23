#!/usr/bin/env bash
# Packs dist/lib (npm run build:lib) as a release archive (docs/EMBEDDING.md,
# "Releases"): solstice-gui-<version>.tar.gz with a solstice-gui/ folder
# holding the library, LICENSE, BUILD.json and a package.json, so that npm
# installs it from its URL, plus its .sha256 file.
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
# This repository's package.json, for the folder itself: nothing to install or build.
node -e '
  const p = require("./package.json");
  const exports = JSON.parse(JSON.stringify(p.exports).replaceAll("./dist/lib/", "./"));
  const { name, description, license, type } = p;
  const repository = { type: "git", url: "git+https://github.com/eguillot/solstice-gui.git" };
  const out = { name, version: process.argv[1], description, license, repository, type, exports };
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
' "$version" > "$stage/solstice-gui/package.json"
name="solstice-gui-$version.tar.gz"
# Sorted names and fixed owner and dates: the same input gives the same archive.
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime='1970-01-01' \
  -C "$stage" -cf - solstice-gui | gzip -n > "$out/$name"
(cd "$out" && sha256sum "$name" > "$name.sha256")

# It installs as a package, and its entries resolve.
archive="$(cd "$out" && pwd)/$name"
mkdir "$stage/host" && cd "$stage/host"
echo '{ "private": true }' > package.json
npm install --offline --ignore-scripts --no-audit --no-fund --loglevel=error "$archive" > /dev/null
node --input-type=module -e '
  import { existsSync, readFileSync } from "node:fs";
  import { fileURLToPath } from "node:url";
  for (const entry of ["solstice-gui", "solstice-gui/style.css"])
    if (!existsSync(fileURLToPath(import.meta.resolve(entry)))) throw new Error(`no ${entry}`);
  const { exports } = JSON.parse(readFileSync("node_modules/solstice-gui/package.json", "utf8"));
  if (!existsSync(`node_modules/solstice-gui/${exports["."].types}`)) throw new Error("no types");
'
echo "$out/$name"
