#!/usr/bin/env bash
# Sets the Flutter app version, which becomes the version in Windows file properties and macOS
# CFBundleShortVersionString, to the Zoo Remote release (1.0.0-rc.1 -> 1.0.0+<run number>).
# Only the OS metadata changes: peers keep seeing the RustDesk protocol version (Cargo.toml).
set -euo pipefail
v=${ZOO_VERSION:?ZOO_VERSION not set}
build=${GITHUB_RUN_NUMBER:-1}
sed -i.bak -E "s/^version: .*/version: ${v%%-*}+${build}/" flutter/pubspec.yaml && rm -f flutter/pubspec.yaml.bak
grep '^version:' flutter/pubspec.yaml
