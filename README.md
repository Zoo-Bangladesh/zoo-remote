# Zoo Remote

Zoo Bangladesh's internal remote support app for Windows and macOS. Installers are for Zoo
Bangladesh team members (download at https://remote.zoobd.com/download/ after signing in with a
verified @zoobd.com Zoo ID). The source code is public here under the GNU AGPL-3.0, as RustDesk's
licence requires.

Zoo Remote V1 is an **attended-support** app. The person who needs help opens Zoo Remote, chooses
**Get Support** and reads out their Device ID. The helper chooses **Give Support**, enters that ID and
sends a request. Nothing is shared until the person being helped clicks **Accept**. Either side can
disconnect at any time.

Zoo Remote is a fork of [RustDesk](https://github.com/rustdesk/rustdesk) and connects through Zoo
Remote's own self-hosted [RustDesk Server OSS](https://github.com/rustdesk/rustdesk-server) at
`remote.zoobd.com`. Like RustDesk, it is licensed under the GNU AGPL-3.0 ([LICENCE](LICENCE)).
RustDesk's own README is kept at [docs/README-RustDesk.md](docs/README-RustDesk.md).

## Pinned versions

| Part | Upstream | Version | Where |
|---|---|---|---|
| Client | rustdesk/rustdesk | **1.5.3** (tag `1.5.3`, commit `95cca3f6`, hbb_common `fae47e0`) | this repository, branch `zoo-remote` |
| Server | rustdesk/rustdesk-server | **1.1.16** (`rustdesk/rustdesk-server:1.1.16@sha256:8ecdab65…3c00`) | [zoo/server/compose.yaml](zoo/server/compose.yaml) |

## What Zoo Remote changes

| Area | Change | Files |
|---|---|---|
| Name and identifiers | App name "Zoo Remote"; macOS bundle `Zoo Remote.app`, identifier `com.zoobd.remote`, URL scheme `zooremote`; Windows product name, company and file description | `src/zoo_remote.rs`, `flutter/macos/Runner/Configs/AppInfo.xcconfig`, `project.pbxproj`, `Info.plist`, `flutter/windows/runner/Runner.rc`, `Cargo.toml` |
| Visual identity | Zoo Bangladesh mark as app, tray and in-app icon; Zoo emerald accent | `zoo/branding/` (generator), `res/`, `flutter/assets/icon.svg`, `flutter/lib/common.dart` |
| Home screen | One screen with **Get Support** (Device ID + Copy) and **Give Support** (Device ID + Request access) | `flutter/lib/desktop/pages/desktop_home_page.dart` |
| Accept window | **Accept** / **Reject** (upstream: Accept / Cancel); **Disconnect** during a session | `flutter/lib/desktop/pages/server_page.dart` |
| Server and key | Compiled in at build time; cannot be changed in the app, by a file next to it, or by renaming the executable | `src/zoo_remote.rs`, `src/common.rs`, `src/platform/windows.rs` |
| Attended only | Every session needs a click on Accept (`approve-mode=click`); only while the Zoo Remote window is open; no permanent password, installation/service, direct IP access, LAN discovery, remote configuration, remote restart, tunnels, terminal, trusted devices or RustDesk update checks | `src/zoo_remote.rs` |
| Builds | Unsigned Windows x64 and macOS (Intel, Apple silicon) builds on GitHub Actions; other upstream workflows removed | `.github/workflows/zoo-build.yml` |

`src/zoo_remote.rs` uses RustDesk's own custom-client settings ("override settings" win over anything
a user, the command line or a remote peer sets, and the UI shows them as locked). In click mode the
host never checks a password (`src/server/connection.rs`), so no password path can open a session
without the click.

## Documentation

- [zoo/docs/server.md](zoo/docs/server.md): the self-hosted server: ports, keys, deployment, verification, staging, backups.
- [zoo/docs/client.md](zoo/docs/client.md): building, the client's server and key, installing the test builds, macOS permissions.
- [zoo/docs/source-availability.md](zoo/docs/source-availability.md): AGPL-3.0 and how the corresponding source goes with every build.
- [zoo/docs/v1-test-log.md](zoo/docs/v1-test-log.md): V1 checks, evidence, and what is still pending.

## Out of scope for V1

Android, iOS, browser access, Zoo IAM sign-in, device management, session audit dashboards and
unattended access are future work.
