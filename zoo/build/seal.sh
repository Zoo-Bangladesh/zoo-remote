#!/usr/bin/env bash
# seal.sh <dir>: encrypt every installer in <dir> for the protected download channel.
#
# This repository is public, and any signed-in GitHub user can download a public repository's
# workflow artifacts. Zoo Remote installers carry the server key and are for Zoo Bangladesh team
# members only, so the workflow uploads them only in this sealed form:
#   <dir>/sealed/<installer>.tar.enc = AES-256-CBC (PBKDF2, 600000 iterations) of a tar holding the
#   installer and its <installer>.sha256, keyed by the ZOO_ARTIFACT_KEY secret.
# The server unseals them with zoo/download/zr-release (unseal), which also checks the checksum.
set -euo pipefail
dir=${1:?usage: seal.sh <dir>}
[ -n "${ZOO_ARTIFACT_KEY:-}" ] || { echo "::error::ZOO_ARTIFACT_KEY secret is missing"; exit 1; }
sum() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi; }
cd "$dir"
mkdir -p sealed
n=0
for f in ZooRemote-*; do
  [ -f "$f" ] || continue
  sum "$f" | sed 's/ \*/  /' > "$f.sha256"
  cat "$f.sha256"
  tar -cf "sealed/$f.tar" "$f" "$f.sha256"
  openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:ZOO_ARTIFACT_KEY \
    -in "sealed/$f.tar" -out "sealed/$f.tar.enc"
  rm -f "sealed/$f.tar"
  n=$((n + 1))
done
[ "$n" -gt 0 ] || { echo "::error::no installer to seal in $dir"; exit 1; }
ls -l sealed
