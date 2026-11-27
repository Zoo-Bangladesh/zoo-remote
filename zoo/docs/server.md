# Zoo Remote server

RustDesk Server OSS **1.1.16** (image pinned by digest in [../server/compose.yaml](../server/compose.yaml)):

- **hbbs**: the ID/rendezvous server. Devices register their ID here, and connection requests and
  hole punching go through it.
- **hbbr**: the relay. It carries a session when the two computers cannot connect directly.

Production runs on the Zoo VPS behind `remote.zoobd.com` (A record → the VPS; no AAAA record).

## Ports

| Port | Protocol | Service | Purpose |
|---|---|---|---|
| 21115 | TCP | hbbs | NAT type test |
| 21116 | TCP | hbbs | ID registration, connection requests |
| 21116 | UDP | hbbs | ID registration, heartbeat, hole punching |
| 21117 | TCP | hbbr | relay |

Only these four are published. 21118 and 21119 (WebSockets for RustDesk's web client) are not,
because browser access is outside V1. The server has no account API (port 21114 in RustDesk Pro), so
clients' API heartbeats to it are simply refused. If a provider firewall sits in front of the host,
open exactly these four.

## Keys

hbbs creates an Ed25519 key pair on first start in the volume `zoo-remote-server-data`:

- `id_ed25519` is the **private** key. It never leaves the server (`chmod 600`; the management
  script never prints it).
- `id_ed25519.pub` is the **public** key, which every client is built with.

Both servers run with `-k _`, so only clients with this public key are served. hbbs answers a
connection request with a wrong key with `LICENSE_MISMATCH`, and hbbr drops a relay request with
a wrong key. (Without `-k`, hbbr 1.1.16 would relay for anyone.)

The public key is not printed in this repository, in workflow logs or by `zr-server` (which shows
a fingerprint). Only Zoo Remote's own builds carry it, so other RustDesk clients cannot use the
server. The release workflow reads it from the repository secret `ZOO_REMOTE_KEY`. The key used
until 2026-11-27 was published here, so it was rotated (see "Rotate the key").

**Back the volume up.** If the key pair is lost, the server gets a new one, and every client built
with the old public key stops working until it is rebuilt and redistributed. On the Zoo VPS the
volume is in Zoo Backup's nightly run (`volume:zoo-remote-server-data` in
`/opt/zoo-backup/conf/paths.list`).

## The client's server and key

Clients get the server host from `zoo/build/<environment>.env` and the public key from the
repository secret `ZOO_REMOTE_KEY`, both at build time:

```bash
./zr-server key | gh secret set ZOO_REMOTE_KEY -R Zoo-Bangladesh/zoo-remote   # never echo it
```

The build workflow passes them to `src/zoo_remote.rs` (`ZOO_REMOTE_SERVER`, `ZOO_REMOTE_KEY`). They
become locked settings: the app uses this host for both the ID server and the relay, and this key.

## Deploy (or update) a server

On the server host, as root, with Docker and the Compose plugin:

```bash
git clone https://github.com/Zoo-Bangladesh/zoo-remote /opt/zoo-remote   # or git pull in an existing clone
cd /opt/zoo-remote/zoo/server
./zr-server up        # pulls the pinned image, starts hbbs, waits for its key pair, starts hbbr,
                      # and checks that both report the same public key
./zr-server key       # prints the public key (pipe it into gh secret set, as above)
./zr-server verify    # protocol checks (below), from this host
./zr-server status    # containers, ports, key fingerprint
./zr-server logs
```

`up` is safe to rerun. On a host that already has the volume it keeps the existing key pair.

**Rollback / stop:** `./zr-server down` removes the containers and keeps the key volume, and
`./zr-server up` brings the same server back with the same key. To change the pinned version, edit
the image line in `compose.yaml` and run `up`. To go back, restore the previous line and run `up`.

**Rotate the key** (for example if it leaked): `./zr-server rotate-key production --yes` archives
the key pair in `/var/lib/zoo-remote/key-archive/<time>/` (root only), lets hbbs create a new one,
and restarts both servers. Then set the secret again (above), rebuild and redistribute the clients:
every client built with the old key stops working at once. To undo it:
`./zr-server restore-key production /var/lib/zoo-remote/key-archive/<time>`. The nightly Zoo Backup
also holds every key pair the volume had.

**Staging:** use a separate host. Create `zoo/server/staging.env` with `ZR_HOST=<staging host>`, run
`./zr-server up staging` there, then put that host and its key in `zoo/build/staging.env` and add
`staging` to the `environment` choices of the two workflows.

## Verify

[../server/verify.py](../server/verify.py) checks the server at the protocol level from wherever it
runs, using only the Python standard library:

```
./zr-server verify      # = python3 zoo/server/verify.py remote.zoobd.com <public key>
ok   21116/udp ID server        RegisterPeerResponse received over UDP
ok   21116/tcp right key        unknown ID with the right key -> ID_NOT_EXIST
ok   21116/tcp wrong key        unknown ID with a wrong key -> LICENSE_MISMATCH
ok   21115/tcp NAT test         TestNatResponse received
ok   21117/tcp relay            two relay requests paired; bytes crossed in both directions
ok   21117/tcp relay wrong key  wrong key dropped by the relay
6/6 checks passed against remote.zoobd.com
```

It stores nothing on the server (no device is registered, and relay pairs live in memory). To run it
from a different network, start the **Zoo Remote server check** workflow
(`.github/workflows/zoo-server-check.yml`) on GitHub.

**A real relayed session:** in a session between two Zoo Remote apps, the connection details show
"Relay" when it goes through hbbr. hbbr logs it too:

```bash
docker logs --since 10m zoo-remote-hbbr 2>&1 | grep -E 'Relayrequest|Relay of'
```

A session that cannot connect directly (for example, both sides behind symmetric NAT or
UDP-blocking firewalls) falls back to the relay by itself.
