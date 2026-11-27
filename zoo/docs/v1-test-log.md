# Zoo Remote V1 test log

V1 ends with a verified Windows and macOS attended-support pilot. Each check records where it ran
and its evidence. **PENDING** means it needs machines or networks that the build environment does
not have. Run those on two real computers on two different internet connections, then fill in the
row.

## Server (remote.zoobd.com, RustDesk Server OSS 1.1.16)

| # | Check | From | Result | Evidence |
|---|---|---|---|---|
| S1 | Containers up, only 21115/tcp, 21116/tcp+udp, 21117/tcp published | Zoo VPS | PASS 2026-11-26 | `zr-server status`; `ss -ltnup` |
| S2 | hbbs and hbbr share one key pair; private key `600`, never printed | Zoo VPS | PASS 2026-11-26 | both logs show the same key (that key was rotated on 2026-11-27); derived public key = `.pub` |
| S3 | `verify.py`: UDP registration, key accepted, wrong key → LICENSE_MISMATCH, NAT test, relay pairing, relay wrong key dropped | Zoo VPS (to its public address) | PASS 6/6 2026-11-26 | `zr-server verify` |
| S4 | The same six checks from another network | GitHub runner 172.208.109.38 | PASS 6/6 2026-11-26 | [run 45869144553](https://github.com/Zoo-Bangladesh/zoo-remote/actions/runs/45869144553) |
| S5 | Key volume in nightly backups | Zoo VPS | PASS 2026-11-26 | `volume:zoo-remote-server-data` resolved by `zoo-backup` |

## Builds

| # | Check | Result | Evidence |
|---|---|---|---|
| B1 | Windows x86_64 build | PASS 2026-11-26 (windows-2022, 39 min) | [run 45879636677](https://github.com/Zoo-Bangladesh/zoo-remote/actions/runs/45879636677); `ZooRemote-1.0.0-pilot.1-windows-x86_64.exe` sha256 `7b5fdb2e…a132`; version resource "Zoo Remote" / "Zoo Bangladesh" |
| B2 | macOS x86_64 build | PASS 2026-11-26 (macos-15-intel, 47 min) | `…-macos-x86_64.dmg` sha256 `ac7f6bbe…17f0`; codesign "valid on disk", bundle id `com.zoobd.remote` |
| B3 | macOS aarch64 build | PASS 2026-11-26 (macos-15, 25 min; two earlier attempts got no runner) | `…-macos-aarch64.dmg` sha256 `70e647cc…bd72`; codesign "valid on disk", bundle id `com.zoobd.remote` |
| B4 | Signing | NOT SIGNED: no certificates (Windows unsigned; macOS ad-hoc, not notarized; see client.md) | published as pre-release [v1.0.0-pilot.1](https://github.com/Zoo-Bangladesh/zoo-remote/releases/tag/v1.0.0-pilot.1); anonymous download + `sha256sum -c` OK |
| B5 | Installation on Windows (runs without install; SmartScreen "Run anyway") | **PENDING** (needs a Windows PC) | |
| B6 | Installation on macOS (drag to Applications; "Open Anyway"; permission cards) | **PENDING** (needs a Mac) | |

## Attended-support sessions (two computers, two different internet connections)

Record for each machine: OS and version, network (e.g. home broadband / mobile hotspot), Zoo Remote
version. "Supporter" uses Give Support; "supported" uses Get Support.

| # | Check | Expected | Result |
|---|---|---|---|
| P1 | Windows → macOS: request, then **Reject** on the Mac | the supporter sees the request refused; no screen, no input at any time | **PENDING** |
| P2 | Windows → macOS: request, then **Accept** | Mac screen visible; mouse and keyboard control work (after Screen Recording + Accessibility are allowed) | **PENDING** |
| P3 | Windows → macOS: **Disconnect** on the Mac during control | control ends immediately; the supporter's window closes | **PENDING** |
| P4 | macOS → Windows: request, then **Reject** on the PC | refused; nothing shared | **PENDING** |
| P5 | macOS → Windows: request, then **Accept** | PC screen visible; mouse and keyboard control work | **PENDING** |
| P6 | macOS → Windows: **Disconnect** on the PC during control | control ends immediately | **PENDING** |
| P7 | Supporter disconnects (closes the session window) | session ends on both sides | **PENDING** |
| P8 | Relay: enter the ID followed by `/r` (e.g. `123456789/r`) to force the relay; Accept | session works through hbbr; `docker logs zoo-remote-hbbr` shows `Relayrequest … got paired` | **PENDING** |
| P9 | No unattended access: with nobody at the supported computer, a request is never answered | no session starts without a click | **PENDING** |
| P10 | Zoo Remote closed on the supported computer: a request is refused | refused (`allow-only-conn-window-open`) | **PENDING** |
| P11 | Settings: no server, security or permanent-password settings; no Install button | locked as in client.md | **PENDING** |
