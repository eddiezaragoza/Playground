#!/usr/bin/env bash
# Builds dist/record-page-background.zip: one folder (record-page-background/) in
# Metadata API format with package.xml, the metadata and README.md. The ZIP deploys
# as is with Workbench (Migration > Deploy) and with
# `sf project deploy start --metadata-dir dist/record-page-background.zip`.
#
# Usage: scripts/build-zip.sh [version]   (default: the latest version in CHANGELOG.md)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-$(grep -m1 -oE '^## \[[0-9]+\.[0-9]+\.[0-9]+\]' "$ROOT/CHANGELOG.md" | tr -d '#[] ')}"
NAME="record-page-background"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cd "$ROOT"
sf project convert source --manifest manifest/package.xml --output-dir "$WORK/$NAME" >/dev/null

# A <fullName> in package.xml would add the components to a named package in the
# target org. The distributable must not have one.
if grep -q "<fullName>" "$WORK/$NAME/package.xml"; then
  echo "package.xml has a fullName; remove it" >&2
  exit 1
fi

sed "s/{{VERSION}}/$VERSION/g" "$ROOT/scripts/zip-README.md" >"$WORK/$NAME/README.md"

mkdir -p "$ROOT/dist"
ZIP="$ROOT/dist/$NAME.zip"
rm -f "$ZIP"
(cd "$WORK" && zip -qrX "$ZIP" "$NAME" -x "*.DS_Store")

echo "$ZIP (version $VERSION)"
unzip -Z1 "$ZIP" | sed 's/^/  /'
shasum -a 256 "$ZIP" | awk '{print "sha256 " $1}'
