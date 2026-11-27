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

## V1 release access rules (2026-11-27)

| # | Check | Result | Evidence |
|---|---|---|---|
| R1 | Server key rotated (the old one was published in this repository) | PASS 00:19 UTC | `zr-server rotate-key`: sha256:6e67a3f1da01 -> sha256:c99f3fab5359; old pair in `/var/lib/zoo-remote/key-archive/20261127T001916Z` (root only) |
| R2 | New key: all protocol checks, from the server and from another network | PASS | `zr-server verify` 6/6; GitHub runner 20.64.182.244 6/6 ([run 45916084187](https://github.com/Zoo-Bangladesh/zoo-remote/actions/runs/45916084187)) |
| R3 | Unmanaged client (stock RustDesk with the old published key, or no key) cannot request a session or use the relay | PASS | verify.py with the old key and with no key: connection request -> `LICENSE_MISMATCH`, relay request dropped (4/6, the two session checks fail as intended). Limit of RustDesk Server OSS: such a client can still *register* an ID over UDP |
| R4 | Key out of source control and logs | PASS | key removed from `zoo/build/production.env`, docs and code defaults; build reads secret `ZOO_REMOTE_KEY` (masked); `zr-server` prints a fingerprint and masks `Key:` log lines. The rotated-out key remains in git history (it no longer works) |
| R5 | Installers never public | PASS | builds upload only sealed (AES-256) artifacts; no GitHub release; pilot release v1.0.0-pilot.1 withdrawn to draft (asset URL 404 anonymously); outside contributors' workflow runs need approval |
| R6 | Download page signed out | PASS | `https://remote.zoobd.com/download/` and every file URL -> 302 to Zoo IAM sign-in (PKCE S256); forged cookie -> 302; Zoo IAM shows its sign-in page for client `zoo-remote` |
| R7 | Admission rule, same proxy image and flags against a throwaway identity provider. The first rule (verified @zoobd.com) was replaced on the owner's instruction (00:45 UTC) by: **member of any Zoo IAM organization, verified email** | PASS (both rules) | organization rule: member of techzoo -> file; of zoo-bangladesh -> file; of both -> file; no organization (Gmail or @zoobd.com) -> 403; unverified member -> 403; unknown organization -> 403; sentinel list (no organization allowed) -> 403 for a member, so an empty list never admits everyone |
| R8 | Unauthorized real account against production Zoo IAM | PASS 00:31 UTC (under the first rule) | owner's Gmail-based Zoo ID signed in at Zoo IAM and was refused: 403 page, proxy log `[AuthFailure] … unauthorized`. Under the organization rule, re-test with an account in no organization: **PENDING** |
| R9 | Approved real account (member of an organization) downloads | **PENDING** (needs an organization member to sign in) | |
| R10 | Allowed organizations kept current | PASS (manual) / timer **PENDING** | `zr-release sync-orgs`: techzoo, zoo-bangladesh; Zoo IAM accepts scope `organization:*` for client zoo-remote (sign-in page). The 10-minute systemd timer is written but not installed |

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
