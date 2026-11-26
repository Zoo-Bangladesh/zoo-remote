# Zoo Remote client (Windows, macOS)

## Build

Builds run on GitHub-hosted runners: this repository is public, so they cost nothing. Start
**Actions → Zoo Remote build (Windows, macOS) → Run workflow** with these inputs:

- **environment:** which `zoo/build/<environment>.env` (server host + public key) is compiled in.
- **version:** used in file names and the pre-release tag `v<version>` (for example `1.0.0-pilot.1`).
- **publish:** create a GitHub pre-release with the files and `SHA256SUMS`. If `v<version>` already
  exists, the files are added to it (checksums merged, and a note names the commit and run). Files
  are published even if another platform failed.
- **windows / macos_intel / macos_arm64:** which platforms to build (all by default).
- **macos_arm64_runner:** GitHub sometimes has no Apple silicon runner free ("job was not acquired
  … capacity constraints"). Retry later, or choose `macos-14` / `macos-latest`.

The workflow (`.github/workflows/zoo-build.yml`) generates the Flutter↔Rust bridge, analyzes the
changed Dart files, then builds in parallel:

| Output | Runner | Toolchain (as upstream 1.5.3) |
|---|---|---|
| `ZooRemote-<version>-windows-x86_64.exe` (single file, runs without installation) | windows-2022 | Rust 1.75, Flutter 3.24.5 + RustDesk engine, LLVM 15, vcpkg `9e593bb1` |
| `ZooRemote-<version>-macos-x86_64.dmg` (Intel, macOS 10.14+) | macos-15-intel | Rust 1.81, Flutter 3.24.5 |
| `ZooRemote-<version>-macos-aarch64.dmg` (Apple silicon, macOS 12.3+) | macos-15 | Rust 1.81, Flutter 3.44.9 |

The first run compiles the vcpkg libraries (FFmpeg and others) and takes longest. Later runs reuse
the GitHub Actions cache.

## Signing status

These are **test builds without a code-signing certificate**:

- **Windows:** not Authenticode-signed. SmartScreen shows "Windows protected your PC" until the
  file builds reputation. Choose *More info → Run anyway*. Signing needs a code-signing certificate
  that Zoo Bangladesh would buy (OV/EV, or Azure Trusted Signing).
- **macOS:** ad-hoc signed (sealed, but no Apple Developer ID) and not notarized. The first launch is
  blocked; then *System Settings → Privacy & Security → Open Anyway*. Notarization needs an Apple
  Developer Program membership (USD 99/year) and a Developer ID certificate.

## Install and use

- **Windows:** download `ZooRemote-…-windows-x86_64.exe` and run it; there is nothing to install.
- **macOS:** open the `.dmg`, drag **Zoo Remote** to Applications, open it, and approve it as above.

**Get Support:** read your Device ID to the helper (or press *Copy*). When their request arrives,
a window shows who is asking with **Accept** and **Reject**. Nothing is shared before *Accept*;
**Disconnect** ends the session at any time.

**Give Support:** enter the other person's Device ID and choose *Request access*. Their screen
appears after they accept. Close the session window (or use its disconnect button) to end it.

### macOS permissions

To be supported on a Mac, Zoo Remote needs:

- **Screen Recording**, to show the screen;
- **Accessibility**, to receive mouse and keyboard control;
- **Input Monitoring**, for some keyboard input.

The Get Support screen shows a *Configure* card for each permission that is missing. It opens the
right pane of System Settings, where you turn on Zoo Remote, then reopen the app. Giving support
from a Mac needs no permissions. Because the build is ad-hoc signed, macOS treats each new build
as a new app, so a new build asks for these permissions again.

## What is locked in this build

From `src/zoo_remote.rs`. These settings cannot be changed in the app, by a file next to it, from
the command line, or by a remote peer:

| Setting | Value | Why |
|---|---|---|
| ID server, relay server, key | `remote.zoobd.com` + its public key | Zoo Remote's own server only |
| `approve-mode` | `click` | every session needs **Accept** on the supported computer |
| `verification-method` | temporary password only | no permanent password |
| `allow-only-conn-window-open` | Y | requests are only possible while Zoo Remote is open |
| installation, service | disabled | no background service that would accept sessions without the user |
| direct IP access, LAN discovery | off | every session goes through Zoo Remote's server |
| remote configuration, remote restart, tunnels, terminal, trusted devices | off | outside attended support |
| logon-screen password, deep-link password/server | off | no password path around the click |
| RustDesk update checks | off | they would offer RustDesk's own builds |
| server and security settings pages | hidden | nothing there to change |

The Windows upstream feature that reads a server and key from the executable's file name is
disabled (`src/platform/windows.rs`), so renaming the file cannot point Zoo Remote elsewhere.

## Branding assets

`zoo/branding/build-icons.cjs` regenerates every icon from the official Zoo mark
(`zoo/branding/zoo-mark.svg`). It renders PNGs in headless Chromium and packs `.ico`/`.icns` files
itself.
