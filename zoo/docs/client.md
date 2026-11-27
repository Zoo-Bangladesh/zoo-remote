# Zoo Remote client (Windows, macOS)

## Build

Builds run on GitHub-hosted runners (free, because the source repository is public). Start
**Actions → Zoo Remote build (Windows, macOS) → Run workflow** with these inputs:

- **environment:** which `zoo/build/<environment>.env` (server host) is compiled in.
- **version:** the Zoo Remote version: file names, the version in the app's About page
  (`1.0.0 (RustDesk 1.5.3)`) and in the Windows/macOS file properties.
- **windows / macos_intel / macos_arm64:** which platforms to build (all by default).
- **macos_arm64_runner:** GitHub sometimes has no Apple silicon runner free ("job was not acquired
  … capacity constraints"). Retry later, or choose `macos-14` / `macos-latest`.

Repository secrets (Settings → Secrets → Actions), never printed by the workflow:

| Secret | What | Where it comes from |
|---|---|---|
| `ZOO_REMOTE_KEY` | the server key compiled into the client | `zoo/server/zr-server key \| gh secret set ZOO_REMOTE_KEY -R Zoo-Bangladesh/zoo-remote` |
| `ZOO_ARTIFACT_KEY` | encrypts the uploaded installers | `/etc/zoo-remote/artifact-key` on the server (root only) |

The workflow (`.github/workflows/zoo-build.yml`) generates the Flutter↔Rust bridge, analyzes the
changed Dart files, builds in parallel, **seals** each installer (`zoo/build/seal.sh`: AES-256 with
the installer's SHA-256 inside), and uploads only the sealed file, because any signed-in GitHub user
can download a public repository's artifacts. Launch jobs then unseal the uploaded files on fresh
runners, check the checksums, install, start Zoo Remote and check its version. Nothing is published
on GitHub: the server takes a finished run into the protected download channel (below).

| Output | Runner | Toolchain (as upstream 1.5.3) |
|---|---|---|
| `ZooRemote-<version>-windows-x86_64.exe` (single file, runs without installation) | windows-2022 | Rust 1.75, Flutter 3.24.5 + RustDesk engine, LLVM 15, vcpkg `9e593bb1` |
| `ZooRemote-<version>-macos-x86_64.dmg` (Intel, macOS 10.14+) | macos-15-intel | Rust 1.81, Flutter 3.24.5 |
| `ZooRemote-<version>-macos-aarch64.dmg` (Apple silicon, macOS 12.3+) | macos-15 | Rust 1.81, Flutter 3.44.9 |

## Protected download channel

`https://remote.zoobd.com/download/` serves the installers to **members of any Zoo IAM
organization** (Keycloak organizations; verified email required) only:
oauth2-proxy (`zoo/download/compose.yaml`, container `zoo-remote-download` on 127.0.0.1:8280, Zoo IAM
client `zoo-remote`) signs people in and serves the files; nginx (Launch Kit site `zoo-remote`,
`sites/zoo-remote/download.nginx`) passes `/download/` and `/oauth2/` to it. On the server, as root:

```bash
cd /opt/zoo-remote/zoo/download
./zr-release pull <run-id> 1.0.0   # a finished, fully green zoo-build run: unseal, check checksums,
                                   # tag v1.0.0 at the run's commit (the public source), publish, write the page
./zr-release check                 # signed-out requests must be sent to Zoo IAM sign-in
./zr-release withdraw 1.0.0        # a faulty release: no longer served or listed, at once (files kept)
./zr-release restore 1.0.0         # serve it again
./zr-release sync-orgs            # allow every enabled organization (timer zoo-remote-orgs, every 10 minutes)
./zr-release up | down | status | logs
```

Releases live in `/srv/zoo-remote/download/<version>/` (root and the proxy's user only). Secrets in
`/etc/zoo-remote/` (root only): `artifact-key`, `iam-client-secret`, `download.env`,
`allowed-orgs.env`. The proxy reads Keycloak's `organization` claim (scope `organization:*`, optional on
client `zoo-remote`) and admits a member of any listed organization. `sync-orgs` lists every enabled
organization read-only from Zoo IAM; it never writes an empty list (that would admit everyone) and
keeps the old list if Zoo IAM cannot be read. With the timer installed
(`zoo/download/systemd/zoo-remote-orgs.{service,timer}` in `/etc/systemd/system`), a new
organization is allowed within 10 minutes. The public page
at `https://remote.zoobd.com/` is unaffected by all of these.

## Signing status

These are **test builds without a code-signing certificate**:

- **Windows:** not Authenticode-signed. SmartScreen shows "Windows protected your PC" until the
  file builds reputation. Choose *More info → Run anyway*. Signing needs a code-signing certificate
  that Zoo Bangladesh would buy (OV/EV, or Azure Trusted Signing).
- **macOS:** ad-hoc signed (sealed, but no Apple Developer ID) and not notarized. The first launch is
  blocked; then *System Settings → Privacy & Security → Open Anyway*. Notarization needs an Apple
  Developer Program membership (USD 99/year) and a Developer ID certificate.

## Install and use

- **Windows:** download `ZooRemote-…-windows-x86_64.exe` from https://remote.zoobd.com/download/
  and run it; there is nothing to install.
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
