#!/usr/bin/env python3
"""ZOO-IDENTITY-PCS-001 privacy checks for the Zoo Remote download channel (standard library only).

    python3 -I zoo/download/test_privacy.py

1. The download pages (page.py) carry no identity or contact data: no email address, phone number,
   coordinates or user name, for a synthetic release.
2. The sign-in proxy (compose.yaml) keeps email addresses out of its logs and passes no identity
   headers on (the upstream is static files).
All data here is synthetic.
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
FAIL = []


def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok:
        FAIL.append(what)


PROHIBITED = [
    (re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'), 'email address'),
    (re.compile(r'\b(email|e-mail|phone|mobile|tel:|latitude|longitude|coords?)\b', re.I), 'contact/location field'),
    (re.compile(r'(?<![\w.-])\+?\d[\d ]{8,}\d(?![\w.-])'), 'phone-like number'),
]


def pages():
    with tempfile.TemporaryDirectory() as t:
        root = Path(t)
        rel = root / '9.9.9-test.1'
        rel.mkdir()
        name = 'ZooRemote-9.9.9-test.1-windows-x86_64.exe'
        (rel / name).write_bytes(b'synthetic test file')
        (rel / 'SHA256SUMS').write_text(f'{"0" * 64}  {name}\n')
        (rel / 'release.json').write_text(json.dumps({
            'version': '9.9.9-test.1', 'tag': 'v9.9.9-test.1', 'commit': 'f' * 40,
            'run': 'https://github.com/Zoo-Bangladesh/zoo-remote/actions/runs/1',
            'published': '2026-01-01T00:00:00Z'}))
        subprocess.run([sys.executable, '-I', str(HERE / 'page.py'), str(root)], check=True)
        out = {p.relative_to(root).as_posix(): p.read_text() for p in root.rglob('index.html')}
    check(set(out) == {'index.html', '9.9.9-test.1/index.html'}, 'page.py writes the top page and the release page')
    for path, text in out.items():
        # The SHA-256 placeholder and URLs are not identity data; drop them before the scan.
        scan = re.sub(r'https?://\S+', '', text).replace('0' * 64, '')
        for rx, label in PROHIBITED:
            m = rx.search(scan)
            check(m is None, f'{path}: no {label}' + (f' (found {m.group(0)!r})' if m else ''))


def proxy():
    text = (HERE / 'compose.yaml').read_text()
    args = re.findall(r'^\s*-\s*"?(--[a-z-]+(?:=[^"\n]*)?)"?\s*$', text, re.M)
    flags = {a.split('=', 1)[0]: (a.split('=', 1)[1] if '=' in a else '') for a in args}
    check(flags.get('--auth-logging') == 'false', 'proxy: auth logging (signed-in email) is off')
    fmt = flags.get('--request-logging-format', '')
    check(bool(fmt) and 'Username' not in fmt, 'proxy: request log format has no user name')
    check(flags.get('--upstream', '').startswith('file://'), 'proxy: upstream is static files (no identity headers reach an app)')
    for f in ('--pass-user-headers', '--set-xauthrequest', '--pass-access-token', '--set-authorization-header'):
        check(flags.get(f, 'false') == 'false', f'proxy: {f} not enabled')


if __name__ == '__main__':
    pages()
    proxy()
    print(f'{len(FAIL)} failed' if FAIL else 'all privacy checks passed')
    sys.exit(1 if FAIL else 0)
