#!/usr/bin/env bash
# unseal.sh <sealed dir> <out dir>: decrypt the files seal.sh made and check every checksum.
# Needs ZOO_ARTIFACT_KEY in the environment. Used by the workflow's launch tests and by
# zoo/download/zr-release on the server.
set -euo pipefail
in=${1:?usage: unseal.sh <sealed dir> <out dir>}; out=${2:?usage: unseal.sh <sealed dir> <out dir>}
[ -n "${ZOO_ARTIFACT_KEY:-}" ] || { echo "unseal: ZOO_ARTIFACT_KEY is missing" >&2; exit 1; }
check() { if command -v sha256sum >/dev/null; then sha256sum -c "$1"; else shasum -a 256 -c "$1"; fi; }
mkdir -p "$out"
n=0
for e in "$in"/*.tar.enc; do
  [ -f "$e" ] || continue
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:ZOO_ARTIFACT_KEY -in "$e" | tar -xf - -C "$out"
  n=$((n + 1))
done
[ "$n" -gt 0 ] || { echo "unseal: nothing to unseal in $in" >&2; exit 1; }
( cd "$out" && for s in *.sha256; do check "$s"; done )
