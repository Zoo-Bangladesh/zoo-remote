# Zoo Remote: cutover to the App VPS 77.216.132.133

Written 2026-12-08 by APP | Zoo Remote [352fd2] for root-08 (source executor) and claude-6f (77.216).
These are planning notes only. Nothing described here has been done.

Source: Core 72.60.123.171. Target: App VPS 77.216.132.133 (CMD-20261208-11 server assignment).
`commands/infra-map.json` (v23) still says `deploy_to 72.60.123.171`, `migration_status planned: not started`.

## 0. State found 2026-12-08 11:15 UTC

- DNS: `remote.zoobd.com A` already points to **77.216.132.133** (owner DNS move, 10:36). No AAAA.
- HTTPS (landing page, `/download/`, `/oauth2/`) works through 77.216 Caddy and is relayed to Core.
- **RustDesk ports 21115/tcp, 21116/tcp, 21116/udp and 21117/tcp are closed or filtered on 77.216.**
  hbbs/hbbr run only on Core. A Zoo Remote client that resolves the name again cannot register, connect or relay.
- Central asked the owner (11:16) for **option (a)**: point `remote.zoobd.com` back to 72.60.123.171.
  Core still has everything: hbbs, hbbr, download proxy, nginx vhost and certificate. No data moves for (a).
- This document is **option (b)**, the proper cutover. Do not use plain L4 port forwarding from 77.216 to Core.
  hbbs would see 77.216's address for every client, so hole punching fails and every session goes through the relay.

## 1. What runs (Core today)

| Part | What | Where |
|---|---|---|
| hbbs | RustDesk ID/rendezvous server 1.1.16 (image pinned by digest) | container `zoo-remote-hbbs`, compose `zoo/server/compose.yaml`, project `zoo-remote-server` |
| hbbr | RustDesk relay 1.1.16 | container `zoo-remote-hbbr`, same compose |
| Server state | key pair `id_ed25519` (private, 0600) + `id_ed25519.pub`, peer DB `db_v2.sqlite3` (+ `-wal`, `-shm`; 1 peer row) | docker volume `zoo-remote-server-data` |
| Download channel | oauth2-proxy v7.15.6 (pinned digest), Zoo IAM client `zoo-remote`, serves `/srv/zoo-remote/download` read-only | container `zoo-remote-download`, `zoo/download/compose.yaml`, 127.0.0.1:8280 |
| Installers | served releases (currently none, only `index.html`), withdrawn releases | `/srv/zoo-remote/download`, `/srv/zoo-remote/withdrawn` (group 65532) |
| Secrets | `iam-client-secret`, `download.env` (client secret + cookie secret), `allowed-orgs.env`, `artifact-key` (unseals CI builds) | `/etc/zoo-remote/` (0700 root, files 0600) |
| Key archive | every key pair retired by `zr-server rotate-key` | `/var/lib/zoo-remote/key-archive/` (0700) |
| Landing page | static site | `/opt/zoo-launch-kit/sites/zoo-remote/public` (36 KB) |
| nginx | vhost `sites-available/zoo-remote.conf` (443: `/download/` and `/oauth2/` -> 127.0.0.1:8280, `/zr-download.css` alias, strict CSP); `conf.d/zoo-remote-acme.conf` (port 80 ACME) | Core nginx |
| Backup | `volume:zoo-remote-server-data`, `/etc/zoo-remote`, `/var/lib/zoo-remote/key-archive`, `/srv/zoo-remote` in `/opt/zoo-backup/conf/paths.list` | Zoo Backup nightly (restic, local) |

Clients have the host `remote.zoobd.com` and the server's **public key** compiled in
(`zoo/build/production.env`, repo secret `ZOO_REMOTE_KEY`). They cannot be changed in the app.
Clients use the same host for the ID server and the relay (hbbs hands out `-r remote.zoobd.com:21117`).

## 2. Write freeze

The writer is **hbbs**: `db_v2.sqlite3` holds the binding of device ID to device key.
SQLite in WAL mode: copy it only while hbbs is **stopped**. Never copy the live files.

Freeze = `cd /opt/zoo-remote/zoo/server && ./zr-server down` on Core.
That removes the containers and keeps the volume. It stops ID registration and relay at once.
Running sessions drop, so announce a short window.

hbbr keeps no state. The download proxy only reads files; nothing writes to `/srv/zoo-remote` except `zr-release pull`.
Do not run `zr-release pull`, `withdraw` or `restore` during the window.

## 3. Never run twice

| Process | Rule |
|---|---|
| hbbs + hbbr | **Never on both hosts at once.** Two ID servers with the same key split device registrations. Clients would land on whichever host DNS gives them. Order: stop on Core, copy, start on 77.216. To roll back, stop on 77.216 first. |
| `zoo-remote-orgs.timer` (`zr-release sync-orgs`) | **Not installed on Core** (unit files are in the repo, `zoo/download/systemd/`, not enabled). Do not enable it on 77.216 either: it needs `/opt/zoo-iam/scripts/lib/admin-api.sh` (Keycloak admin API), which stays on Core. Without it, `allowed-orgs.env` is a static copy. If it is ever enabled, enable it on one host only. |
| download proxy | Stateless (cookie sessions are signed with the cookie secret). It may run on both hosts briefly. Keep the same `download.env` so signed-in people stay signed in. |

## 4. Secrets and state that move unchanged (byte-identical, check sha256 on both sides)

1. Volume `zoo-remote-server-data`, cold copy after `zr-server down`: `id_ed25519`, `id_ed25519.pub`, `db_v2.sqlite3*`, `.config/`.
   **The key pair must not change.** If hbbs starts without it, it creates a new pair. Every built client then gets
   `LICENSE_MISMATCH` until it is rebuilt and redistributed.
   Before the first start on 77.216, restore the volume and confirm `id_ed25519.pub` matches Core's (sha256).
   After the start, `./zr-server status` must show the same key fingerprint as on Core.
2. `/etc/zoo-remote/` (all four files, 0600 root, directory 0700). Do not let `zr-release up` regenerate `download.env`.
   It only writes the file when it is missing, so copy it first.
3. `/var/lib/zoo-remote/key-archive/` (0700): holds the retired pre-2026-11-27 key pair; keep it.
4. `/srv/zoo-remote/` with owner root, group 65532 (oauth2-proxy user), dirs 0750, files 0640. `zr-release page` re-applies the permissions.
5. `/opt/zoo-launch-kit/sites/zoo-remote/public` (landing page) or the equivalent Caddy root.
6. TLS: the dedicated certificate for remote.zoobd.com was copied to 77.216 at 10:41 (APP-DEPENDENCIES.md); Caddy may also issue its own.

The repo checkout itself (`/opt/zoo-remote`, branch `zoo-remote`) can be a fresh clone. It contains no secrets.
`zoo/server/production.env` only holds the host name.

## 5. 77.216 side (claude-6f)

- **ufw / provider firewall: open exactly 21115/tcp, 21116/tcp, 21116/udp, 21117/tcp.** Do not open 21118/21119 (web client, out of scope) or 21114.
- Docker publishes the ports directly (compose `ports:`). Docker bypasses ufw's INPUT chain, so check reachability from outside as well as the ufw rules.
- Free ports check before start: `ss -lntup | grep -E ':2111[5-7]'` on 77.216 must be empty.
- Memory: hbbs mem_limit 256m, hbbr 384m, proxy 96m.

## 6. HTTPS path on 77.216 (Caddy is the only public gateway, CMD-20261208-09)

Port the Core nginx vhost to a Caddy block for `remote.zoobd.com`:

- `/download/*` and `/oauth2/*` -> `127.0.0.1:8280` (oauth2-proxy, published on loopback only).
  Send `X-Forwarded-Proto https`, `Host remote.zoobd.com` and `X-Real-IP` / `X-Forwarded-For` = the client address, **overwritten, not appended**.
  oauth2-proxy trusts 172.16.0.0/12 and 192.168.0.0/16 as proxies (Docker bridge).
- `/download` -> 301 `/download/`.
- `/zr-download.css` -> file `/opt/zoo-remote/zoo/download/static/download.css`.
- everything else: static landing page, SPA fallback to `/index.html`.
- Headers to keep: HSTS, `X-Content-Type-Options nosniff`, `X-Frame-Options DENY`, `Referrer-Policy strict-origin-when-cross-origin`,
  `Permissions-Policy camera=(), microphone=(), geolocation=()`,
  `Content-Security-Policy default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
- Cookie `__Host-zoo-remote` needs HTTPS and no Domain attribute; fine behind Caddy.
- 77.216 needs outbound HTTPS to `iam.zoobd.com` (OIDC discovery, token, JWKS).

## 7. IAM and Notify dependencies

- Zoo IAM client `zoo-remote` (realm `zoo`, confidential, PKCE S256, scope `organization:*`). Redirect URI is
  `https://remote.zoobd.com/oauth2/callback`, so it is host-based and **needs no IAM change**. The secret moves unchanged.
- `zr-release sync-orgs` reads organizations through the Keycloak admin API on Core (see section 3). Not needed for the cutover.
- `zr-release pull` needs `gh` with access to Zoo-Bangladesh/zoo-remote and `/etc/zoo-remote/artifact-key`. It only runs at release time; it can stay on Core or move.
- Zoo Notify: **no dependency** (Zoo Remote sends no notifications).
- Desktop clients: no change. Same host name, same public key.

## 8. Cutover sequence (option b)

1. Pre-stage on 77.216 (nothing started): clone the repo, copy secrets (section 4, items 2-5), pull the pinned images, write the Caddy block (not active), open ufw (section 5).
2. Agree a window with the owner. Note: DNS may already point at 77.216 (section 0); if it was reverted to Core, the DNS switch is step 7.
3. Core: `./zr-server down`; check that `docker ps` shows no `zoo-remote-hbb*`.
4. Cold-copy volume `zoo-remote-server-data` and verify sha256 of every file on both sides.
5. 77.216: `cd /opt/zoo-remote/zoo/server && ./zr-server up` (it keeps an existing key pair), then `./zr-server status`: the fingerprint must equal Core's.
6. 77.216: `cd ../download && ./zr-release up && ./zr-release check`; activate the Caddy block.
7. DNS `remote.zoobd.com A 77.216.132.133` if it is not already there.
8. Verify from Core / outside: `python3 zoo/server/verify.py remote.zoobd.com <pubkey>` must give **6/6**.
   It registers nothing; the pubkey comes from `./zr-server key`, which must not be printed into logs.
   Also run the GitHub workflow **Zoo Remote server check** (other network), `zr-release check`, and a real session between two Zoo Remote apps (one relayed).
9. Core: leave hbbs/hbbr **down** and leave the volume in place (it is the rollback copy). Stop `zoo-remote-download` on Core after step 8 passes; its vhost then only serves rollback.

## 9. Rollback

- **Before DNS points at 77.216 (or while it points at Core):** `./zr-server down` on 77.216, then `./zr-server up` on Core. Core's volume is untouched, so it comes back with the same key.
- **After DNS points at 77.216:** `./zr-server down` on 77.216. Copy its volume back to Core only if devices registered meanwhile; otherwise Core's copy is fine.
  `zr-server up` on Core, then DNS `remote.zoobd.com A 72.60.123.171`, then `zr-release up` on Core if it was stopped.
- Never `zr-server rotate-key` as part of a rollback. Never delete volume `zoo-remote-server-data` on either host.
- Key emergency: `zr-server restore-key production <archive dir>`; the nightly Zoo Backup holds every key pair the volume had.
