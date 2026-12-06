#!/usr/bin/env bash
# Builds a release archive for a Linux server from the current commit:
#   deploy/linux/make_release.sh            -> ../_releases/bcs-<date>-<commit>.tar.gz
#   deploy/linux/make_release.sh --allow-dirty   test build of the working tree (<commit>-dirty)
#
# The archive holds the committed sources (git archive: no secrets, no local data) plus the
# built web apps and the compiled Births API, so the server needs no build tools. Run it on
# the development machine (Git Bash or Linux) from a clean working tree.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"

DIRTY=0
[ "${1:-}" = --allow-dirty ] && DIRTY=1
COMMIT=$(git rev-parse --short HEAD)
if [ -n "$(git status --porcelain | grep -v '^?? my_dev_tools/')" ]; then
  [ $DIRTY = 1 ] || { echo "uncommitted changes: commit them first, the release must match a commit" >&2; exit 1; }
  COMMIT="$COMMIT-dirty"
fi
NAME="bcs-$(date +%Y%m%d)-$COMMIT"
OUT_DIR="$ROOT/../_releases"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$OUT_DIR"

echo "sources at $COMMIT"
if [ $DIRTY = 1 ]; then
  # Tracked and new files of the working tree, minus anything git ignores (secrets, data).
  mkdir -p "$STAGE/bcs"
  git ls-files -z --cached --others --exclude-standard | grep -zv '^my_dev_tools/' \
    | while IFS= read -r -d '' f; do [ -f "$f" ] && echo "$f"; done | tar -cf - -T - | tar -x -C "$STAGE/bcs"
else
  git archive --format=tar --prefix="bcs/" HEAD | tar -x -C "$STAGE"
fi

for app in births/frontend statistics/frontend admin/frontend births/backend; do
  echo "building $app"
  (cd "$app" && { [ -d node_modules ] || npm ci --no-audit --no-fund >/dev/null; } && npm run build >/dev/null)
  mkdir -p "$STAGE/bcs/$app"
  cp -r "$app/dist" "$STAGE/bcs/$app/"
done

echo "$COMMIT" > "$STAGE/bcs/RELEASE"
tar -czf "$OUT_DIR/$NAME.tar.gz" -C "$STAGE" bcs
( cd "$OUT_DIR" && sha256sum "$NAME.tar.gz" > "$NAME.tar.gz.sha256" )
echo "release: $OUT_DIR/$NAME.tar.gz ($(du -h "$OUT_DIR/$NAME.tar.gz" | cut -f1))"
