#!/usr/bin/env python3
"""Write the Zoo Remote download pages (index.html) for the protected download channel.

    page.py <served root>          e.g. /srv/zoo-remote/download

Every release is a folder <root>/<version>/ holding the installers, SHA256SUMS and release.json
(written by zr-release pull). The top page shows the newest release, older releases and the
source-code offer; each release folder gets its own page. Only files listed in SHA256SUMS are
linked. No scripts, no outside requests: the page follows the remote.zoobd.com CSP.
"""
import html
import json
import os
import sys
from pathlib import Path

REPO = 'https://github.com/Zoo-Bangladesh/zoo-remote'
PLATFORM = {
    'windows-x86_64.exe': ('Windows', 'Windows 10 or 11, 64-bit (x64). Runs without installation.'),
    'macos-aarch64.dmg': ('macOS, Apple silicon', 'M1 or later, macOS 12.3 or later.'),
    'macos-x86_64.dmg': ('macOS, Intel', 'Intel Macs, macOS 10.14 or later (also runs on Apple silicon through Rosetta 2).'),
}
ORDER = list(PLATFORM)


def human(n):
    return f'{n / 1048576:.1f} MB'


def releases(root):
    out = []
    for d in root.iterdir():
        meta = d / 'release.json'
        if d.is_dir() and meta.is_file():
            r = json.loads(meta.read_text())
            sums = {}
            for line in (d / 'SHA256SUMS').read_text().splitlines():
                h, _, name = line.partition('  ')
                if name and (d / name).is_file():
                    sums[name] = h
            r['files'] = sorted(sums.items(), key=lambda kv: next(
                (i for i, k in enumerate(ORDER) if kv[0].endswith(k)), 99))
            r['dir'] = d
            out.append(r)
    return sorted(out, key=lambda r: r['published'], reverse=True)


def files_html(r, prefix):
    rows = []
    for name, sha in r['files']:
        label, note = next((v for k, v in PLATFORM.items() if name.endswith(k)), (name, ''))
        size = human((r['dir'] / name).stat().st_size)
        rows.append(f'''<div class="card">
  <h3>{html.escape(label)}</h3>
  <p class="meta">{html.escape(note)}</p>
  <a class="btn" href="{prefix}{html.escape(name)}" download>Download for {html.escape(label)}</a>
  <p class="meta"><code>{html.escape(name)}</code> · {size}</p>
  <p class="meta">SHA-256 <span class="sha">{html.escape(sha)}</span></p>
</div>''')
    return '\n'.join(rows)


def page(title, body):
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{html.escape(title)}</title>
<link rel="stylesheet" href="/zr-download.css">
</head>
<body>
<main class="wrap">
{body}
<footer>Zoo Remote downloads are for members of Zoo IAM organizations. It is a modified version of
<a href="https://github.com/rustdesk/rustdesk">RustDesk</a> and, like RustDesk, licensed under the
GNU AGPL-3.0. <a href="/oauth2/sign_out?rd=https%3A%2F%2Fremote.zoobd.com%2F">Sign out</a></footer>
</main>
</body>
</html>
'''


INSTALL = '''<h2>Install</h2>
<div class="notice"><strong>These builds are not code-signed yet.</strong> Check the SHA-256 above
if you like (Windows: <code>certutil -hashfile &lt;file&gt; SHA256</code>; macOS:
<code>shasum -a 256 &lt;file&gt;</code>).</div>
<ul>
<li><strong>Windows:</strong> run the downloaded file. When SmartScreen says "Windows protected your PC",
choose <em>More info</em> → <em>Run anyway</em>.</li>
<li><strong>macOS:</strong> open the disk image and drag <em>Zoo Remote</em> to Applications. Open it once;
macOS blocks it. Then <em>System Settings → Privacy &amp; Security → Open Anyway</em>. To be supported,
allow <em>Screen Recording</em> and <em>Accessibility</em> (and <em>Input Monitoring</em> if asked) for
Zoo Remote, then reopen it.</li>
</ul>
<h2>Use</h2>
<ul>
<li><strong>Get Support:</strong> read your Device ID to the person helping you. Their request shows who is
asking, with <strong>Accept</strong> and <strong>Reject</strong>. Nothing is shared before you accept, and
<strong>Disconnect</strong> ends the session at any time.</li>
<li><strong>Give Support:</strong> enter the other person's Device ID and choose <em>Request access</em>.</li>
</ul>'''


def main():
    root = Path(sys.argv[1])
    rs = releases(root)
    if rs:
        cur = rs[0]
        tag = cur['tag']
        body = f'''<h1>Zoo Remote downloads</h1>
<p class="sub">Version <strong>{html.escape(cur['version'])}</strong> · released {html.escape(cur['published'][:10])} ·
source <a href="{REPO}/tree/{html.escape(tag)}">{html.escape(tag)}</a></p>
{files_html(cur, cur['version'] + '/')}
{INSTALL}'''
        older = rs[1:]
        if older:
            body += '<h2>Earlier versions</h2>\n<ul>' + ''.join(
                f'<li><a href="{html.escape(r["version"])}/">{html.escape(r["version"])}</a> '
                f'({html.escape(r["published"][:10])})</li>' for r in older) + '</ul>'
        body += f'''<h2>Source code</h2>
<p>The source code of every version is public: <a href="{REPO}">{REPO.replace("https://", "")}</a>
(tag <code>v&lt;version&gt;</code>). The download page and the app link to it, as the GNU AGPL-3.0 requires.</p>'''
    else:
        body = '''<h1>Zoo Remote downloads</h1>
<div class="notice">No release is available right now. Please check back later.</div>'''
    write(root / 'index.html', page('Zoo Remote downloads', body))
    for r in rs:
        b = f'''<h1>Zoo Remote {html.escape(r['version'])}</h1>
<p class="sub">Released {html.escape(r['published'][:10])} · built from commit
<a href="{REPO}/commit/{html.escape(r['commit'])}"><code>{html.escape(r['commit'][:8])}</code></a>
(source <a href="{REPO}/tree/{html.escape(r['tag'])}">{html.escape(r['tag'])}</a>) ·
<a href="../">all downloads</a></p>
{files_html(r, '')}
{INSTALL}'''
        write(r['dir'] / 'index.html', page(f'Zoo Remote {r["version"]}', b))


def write(path, text):
    tmp = path.with_name('.' + path.name + '.tmp')
    tmp.write_text(text)
    os.chmod(tmp, 0o640)
    os.replace(tmp, path)


if __name__ == '__main__':
    main()
