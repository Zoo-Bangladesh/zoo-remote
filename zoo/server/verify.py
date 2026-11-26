#!/usr/bin/env python3
"""Protocol checks for a Zoo Remote (RustDesk Server OSS) server, run from any network.

    python3 verify.py <host> <public key>

  1. 21116/udp  RegisterPeer for a throwaway ID gets RegisterPeerResponse    (ID server over UDP)
  2. 21116/tcp  connection request with the right key for an unknown ID: ID_NOT_EXIST
  3. 21116/tcp  the same with a wrong key: LICENSE_MISMATCH                  (key enforced)
  4. 21115/tcp  NAT test request gets a NAT test response
  5. 21117/tcp  two relay requests with the right key and one uuid are paired and carry bytes both ways
  6. 21117/tcp  a relay request with a wrong key is dropped                  (relay key enforced)

Nothing is stored on the server: RegisterPeer for an unknown ID is answered without being saved
(only RegisterPk saves a device, and this script never sends it), and relay pairs live in memory.
Standard library only, so it runs on a fresh CI runner. Exit code 0 = every check passed.
"""
import os
import socket
import sys
import time

TIMEOUT = 6


# ---- minimal protobuf (proto3) encoding/decoding: varint and length-delimited fields only
def varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def field(num, value):
    if isinstance(value, (bool, int)):
        return varint(num << 3) + varint(int(value))
    data = value.encode() if isinstance(value, str) else value
    return varint(num << 3 | 2) + varint(len(data)) + data


def message(num, *fields):
    """A RendezvousMessage whose oneof field `num` holds a message built from `fields`."""
    return field(num, b''.join(fields))


def parse(data):
    """{field number: [values]} for one protobuf message (varint and length-delimited fields)."""
    out, i = {}, 0
    while i < len(data):
        key, i = read_varint(data, i)
        num, wire = key >> 3, key & 7
        if wire == 0:
            val, i = read_varint(data, i)
        elif wire == 2:
            n, i = read_varint(data, i)
            val, i = data[i:i + n], i + n
        else:
            raise ValueError(f'unexpected wire type {wire}')
        out.setdefault(num, []).append(val)
    return out


def read_varint(data, i):
    shift = n = 0
    while True:
        b = data[i]
        i += 1
        n |= (b & 0x7F) << shift
        shift += 7
        if not b & 0x80:
            return n, i


def frame(data):
    """RustDesk's TCP framing (hbb_common BytesCodec): a 1-4 byte little-endian length header."""
    n = len(data)
    if n <= 0x3F:
        head = bytes([n << 2])
    elif n <= 0x3FFF:
        head = ((n << 2) | 1).to_bytes(2, 'little')
    elif n <= 0x3FFFFF:
        head = ((n << 2) | 2).to_bytes(3, 'little')
    else:
        head = ((n << 2) | 3).to_bytes(4, 'little')
    return head + data


def recv_exact(sock, n):
    buf = b''
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError('connection closed')
        buf += chunk
    return buf


def recv_frame(sock):
    first = recv_exact(sock, 1)[0]
    size = (first & 3) + 1
    head = first.to_bytes(1, 'little') + (recv_exact(sock, size - 1) if size > 1 else b'')
    return recv_exact(sock, int.from_bytes(head, 'little') >> 2)


def union(msg):
    """(oneof field number, inner fields) of a RendezvousMessage."""
    top = parse(msg)
    if len(top) != 1:
        raise ValueError(f'expected one oneof field, got {sorted(top)}')
    num, (inner,) = next(iter(top.items()))
    return num, parse(inner)


def tcp(host, port):
    return socket.create_connection((host, port), timeout=TIMEOUT)


# ---- checks
def check_udp_register(host):
    pid = 'zr-check-' + os.urandom(4).hex()
    req = message(6, field(1, pid), field(2, 0))                                   # RegisterPeer
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(3)
        for _ in range(3):
            s.sendto(req, (host, 21116))
            try:
                data, _ = s.recvfrom(4096)
            except socket.timeout:
                continue
            num, _ = union(data)
            if num == 7:                                                           # RegisterPeerResponse
                return True, 'RegisterPeerResponse received over UDP'
            return False, f'unexpected UDP reply (oneof field {num})'
    return False, 'no UDP reply (is 21116/udp open?)'


def punch_hole(host, key):
    pid = 'zr-check-' + os.urandom(4).hex()
    req = message(8, field(1, pid), field(3, key), field(6, '1.5.3'))              # PunchHoleRequest
    with tcp(host, 21116) as s:
        s.sendall(frame(req))
        num, f = union(recv_frame(s))
    if num != 11:                                                                  # PunchHoleResponse
        raise ValueError(f'unexpected reply (oneof field {num})')
    return {0: 'ID_NOT_EXIST', 2: 'OFFLINE', 3: 'LICENSE_MISMATCH', 4: 'LICENSE_OVERUSE'}.get(f.get(3, [0])[0], '?')


def check_tcp_right_key(host, key):
    r = punch_hole(host, key)
    return r == 'ID_NOT_EXIST', f'unknown ID with the right key -> {r}'


def check_tcp_wrong_key(host, key):
    r = punch_hole(host, 'wrong-' + key[:8])
    return r == 'LICENSE_MISMATCH', f'unknown ID with a wrong key -> {r}'


def check_nat_test(host):
    with tcp(host, 21115) as s:
        s.sendall(frame(message(20, field(1, 0))))                                 # TestNatRequest
        num, f = union(recv_frame(s))
    return num == 21, f'TestNatResponse received (seen source port {f.get(1, [0])[0]})'


def relay_request(host, key, uuid):
    s = tcp(host, 21117)
    s.sendall(frame(message(18, field(2, uuid), field(6, key))))                   # RequestRelay
    return s


def check_relay(host, key):
    uuid = 'zr-check-' + os.urandom(8).hex()
    a = relay_request(host, key, uuid)
    time.sleep(0.5)                                     # a waits; b's request completes the pair
    b = relay_request(host, key, uuid)
    try:
        a.sendall(b'zoo-remote relay a->b')
        got_b = recv_exact(b, 21)
        b.sendall(b'zoo-remote relay b->a')
        got_a = recv_exact(a, 21)
    finally:
        a.close()
        b.close()
    ok = got_b == b'zoo-remote relay a->b' and got_a == b'zoo-remote relay b->a'
    return ok, 'two relay requests paired; bytes crossed in both directions' if ok else f'got {got_b!r} / {got_a!r}'


def check_relay_wrong_key(host, key):
    s = relay_request(host, 'wrong-' + key[:8], 'zr-check-' + os.urandom(8).hex())
    s.settimeout(5)
    try:
        closed = s.recv(1) == b''
    except socket.timeout:
        closed = False                                  # still open: waiting for a partner = not enforced
    except OSError:
        closed = True
    finally:
        s.close()
    return closed, 'wrong key dropped by the relay' if closed else 'relay kept a wrong-key request open'


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    host, key = sys.argv[1], sys.argv[2]
    checks = [('21116/udp ID server', check_udp_register, (host,)),
              ('21116/tcp right key', check_tcp_right_key, (host, key)),
              ('21116/tcp wrong key', check_tcp_wrong_key, (host, key)),
              ('21115/tcp NAT test', check_nat_test, (host,)),
              ('21117/tcp relay', check_relay, (host, key)),
              ('21117/tcp relay wrong key', check_relay_wrong_key, (host, key))]
    failed = 0
    for name, fn, args in checks:
        try:
            ok, info = fn(*args)
        except Exception as ex:  # noqa: BLE001 - report every failure the same way
            ok, info = False, f'{type(ex).__name__}: {ex}'
        failed += not ok
        print(f'{"ok  " if ok else "FAIL"} {name:26} {info}', flush=True)
    print(f'{len(checks) - failed}/{len(checks)} checks passed against {host}')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
