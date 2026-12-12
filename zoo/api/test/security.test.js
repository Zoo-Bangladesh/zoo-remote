import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, PEOPLE, device, Browser } from './helpers.js';
import { loadConfig } from '../lib/config.js';

const XSS = '<script>alert("x")</script>';

test('untrusted text is escaped on every page and security headers are set', async () => {
  const t = await setup();
  try {
    const bad = device('400000001', undefined, XSS);
    const person = { ...PEOPLE.admin, name: XSS, organization: ['<img src=x>'] };
    const { page, token } = await t.signInDevice(person, bad);
    assert.ok(token);
    const web = await t.signInPortal(person);
    const csrf = await web.csrf('/account');
    const fields = { id: bad.id, uuid: bad.uuid };
    await t.call('POST', '/api/sysinfo', { body: { ...fields, hostname: XSS, os: XSS, cpu: XSS, username: XSS } });
    await t.call('POST', '/api/audit/conn', { body: { ...fields, peer: [XSS, XSS], type: 0, conn_id: 1, session_id: 5 } });
    await t.call('POST', '/api/audit/conn', { body: { id: bad.id, session_id: 5, note: XSS } });
    await t.call('POST', '/api/audit/file', { body: { ...fields, conn_id: 1, peer_id: XSS, path: XSS, info: JSON.stringify({ name: XSS, files: [[XSS, 1]] }) } });
    await t.call('POST', '/api/audit/alarm', { body: { ...fields, conn_id: 1, typ: 1, info: JSON.stringify({ name: XSS }) } });
    await web.fetch('/groups', { form: { csrf, name: XSS } });

    const pages = [page];
    for (const path of ['/', '/devices/1', '/groups', '/history', '/files', '/users', '/account', '/support']) {
      const res = await web.fetch(path);
      assert.equal(res.status, 200, path);
      const csp = res.headers.get('content-security-policy');
      assert.match(csp, /default-src 'none'/);
      assert.doesNotMatch(csp, /unsafe-inline/);
      pages.push(res);
    }
    for (const { body } of pages) {
      assert.doesNotMatch(body, /<script|<img/i);
    }
    assert.ok(pages[1].body.includes('&lt;script&gt;'));
    const style = await new Browser(t.base).fetch('/style.css');
    assert.match(style.body, /prefers-color-scheme:dark/);
    assert.doesNotMatch(style.body, /gradient|url\(/);
  } finally {
    await t.close();
  }
});

test('oversized bodies and excess requests are refused', async () => {
  const t = await setup({ RATE_DEVICE_PER_ID_PER_MIN: '5', RATE_SIGNIN_PER_MIN: '3', MAX_UNENROLLED: '2' });
  try {
    const big = 'x'.repeat(70 * 1024);
    for (const path of ['/api/heartbeat', '/api/sysinfo', '/api/audit/file', '/api/oidc/auth']) {
      assert.equal((await t.call('POST', path, { body: { id: '1', uuid: 'eA==', pad: big } })).status, 413, path);
    }
    assert.equal((await t.call('POST', '/api/heartbeat', { raw: 'not json' })).status, 400);
    assert.equal((await t.call('POST', '/api/heartbeat', { body: { id: '<x>', uuid: 'eA==' } })).status, 400);

    // Unenrolled storage is capped.
    for (const id of ['500', '501', '502']) {
      await t.call('POST', '/api/heartbeat', { body: { id, uuid: 'eA==' } });
    }
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM unenrolled').n, 2);
    assert.equal((await t.call('POST', '/api/sysinfo', { body: { id: '503', uuid: 'eA==' } })).text, 'RATE_LIMITED');

    const beats = [];
    for (let i = 0; i < 7; i++) beats.push((await t.call('POST', '/api/heartbeat', { body: { id: '600', uuid: 'eA==' } })).status);
    assert.deepEqual(beats, [200, 200, 200, 200, 200, 429, 429]);

    const starts = [];
    for (let i = 0; i < 5; i++) {
      starts.push((await t.call('POST', '/api/oidc/auth', { body: { op: 'zoo', id: '700', uuid: 'eA==' } })).status);
    }
    assert.deepEqual(starts.slice(-2), [429, 429]);
    t.advance(61_000);
    assert.equal((await t.call('POST', '/api/heartbeat', { body: { id: '600', uuid: 'eA==' } })).status, 200);
  } finally {
    await t.close();
  }
});

test('address book size limit', async () => {
  const t = await setup();
  try {
    const { token } = await t.signInDevice(PEOPLE.alice, device('800'));
    const ok = await t.call('POST', '/api/ab', { token, body: { data: 'x'.repeat(500 * 1024) } });
    assert.equal(ok.status, 200);
    const tooBig = await t.call('POST', '/api/ab', { token, body: { data: 'x'.repeat(1100 * 1024) } });
    assert.equal(tooBig.status, 413);
  } finally {
    await t.close();
  }
});

test('configuration refuses plain http and missing secrets', () => {
  const good = { PUBLIC_URL: 'https://remote.example.test', OIDC_CLIENT_SECRET: 's' };
  assert.equal(loadConfig(good).issuer, 'https://iam.zooever.com/realms/zoo');
  assert.throws(() => loadConfig({ ...good, PUBLIC_URL: 'http://remote.example.test' }), /https/);
  assert.throws(() => loadConfig({ ...good, OIDC_CLIENT_SECRET: '' }), /required/);
});
