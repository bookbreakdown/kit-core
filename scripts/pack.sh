#!/usr/bin/env bash
# Pack every kit package into a tarball an app vendors by path, stamped with the trunk commit.
#
#   scripts/pack.sh [out-dir]            (default: dist/packs, gitignored)
#   KIT_PACK_ALLOW_DIRTY=1 scripts/pack.sh   (local experiments only: the stamp gets "-dirty")
#
# Each tarball's package.json gains "kitCommit": "<full sha>", so a consuming app can read
# node_modules/@libraryofages/<pkg>/package.json and know exactly which kit commit it runs.
# The working tree is never modified: each package is staged in a temporary copy.
# Exits non-zero on any failure (dirty tree, missing package, failed pack, stamp not found).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
out="${1:-dist/packs}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"

commit="$(git rev-parse HEAD)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  if [ "${KIT_PACK_ALLOW_DIRTY:-}" = "1" ]; then
    commit="${commit}-dirty"
  else
    echo "pack.sh: working tree has uncommitted changes; commit first (or KIT_PACK_ALLOW_DIRTY=1)" >&2
    exit 1
  fi
fi

stage="$(mktemp -d "${TMPDIR:-/tmp}/kit-pack.XXXXXX")"
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$stage"' EXIT

for pkg in kit-core reader player downloads auth shell; do
  src="packages/$pkg"
  [ -f "$src/package.json" ] || { echo "pack.sh: missing $src/package.json" >&2; exit 1; }
  dst="$stage/$pkg"
  mkdir -p "$dst"
  # Copy the package without node_modules; npm's "files" field decides what ships.
  tar -C "$src" --exclude=node_modules -cf - . | tar -C "$dst" -xf -
  node -e '
    const fs = require("fs"); const p = process.argv[1];
    const j = JSON.parse(fs.readFileSync(p, "utf8"));
    j.kitCommit = process.argv[2];
    fs.writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
  ' "$dst/package.json" "$commit"
  file="$(cd "$dst" && npm pack --silent --ignore-scripts --pack-destination "$out" | tail -n1)"
  [ -f "$out/$file" ] || { echo "pack.sh: npm pack produced no tarball for $pkg" >&2; exit 1; }
  stamped="$(tar -xzOf "$out/$file" package/package.json | node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => process.stdout.write(JSON.parse(s).kitCommit || ""));
  ')"
  [ "$stamped" = "$commit" ] || { echo "pack.sh: $file is not stamped with $commit" >&2; exit 1; }
  echo "$out/$file kitCommit=$commit"
done
