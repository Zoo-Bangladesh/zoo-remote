import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setup, Browser, PEOPLE, device } from './helpers.js';

let t;
before(async () => { t = await setup({ RATE_SIGNIN_PER_MIN: '1000' }); });
after(async () => { await t.close(); });

test('login options and address book endpoints match the client', async () => {
  assert.deepEqual((await t.call('GET', '/api/login-options')).data, ['oidc/zoo']);
  assert.equal((await t.call('POST', '/api/ab/settings')).status, 404);
  assert.equal((await t.call('POST', '/api/ab/personal')).status, 404);
  assert.equal((await t.call('GET', '/api/users')).status, 401);
});

test('full sign-in needs browser confirmation and uses PKCE S256', async () => {
  const laptop = device('111111111', undefined, 'work-laptop');
  t.provider.state.next = { person: PEOPLE.alice };
  const flow = await t.startDevice(laptop);
  assert.equal(new URL(flow.url).origin, t.base);
  assert.ok(!flow.url.includes(flow.code), 'browser link must not carry the polling secret');

  const browser = new Browser(t.base);
  const page = await browser.through(flow.url);
  assert.equal(page.status, 200);
  for (const shown of ['work-laptop', 'linux', '111111111', 'alice@example.test']) assert.ok(page.body.includes(shown), shown);

  const sent = t.provider.state.requests.at(-1);
  assert.equal(sent.code_challenge_method, 'S256');
  assert.ok(sent.code_challenge.length >= 43);
  assert.equal(sent.scope, 'openid email profile organization:*');
  assert.equal(sent.redirect_uri, `${t.base}/auth/callback`);

  // Signed in at IAM, but no token until confirmed.
  assert.deepEqual(await t.query(flow, laptop), { error: 'No authed oidc is found' });

  const csrf = /name="csrf" value="([^"]+)"/.exec(page.body)[1];
  const form = { csrf, decision: 'approve', org: 'acme' };
  assert.equal((await browser.fetch('/auth/confirm', { form: { ...form, csrf: 'wrong' } })).status, 403);
  assert.equal((await new Browser(t.base).fetch('/auth/confirm', { form })).status, 403, 'other browser');
  assert.equal((await browser.fetch('/auth/confirm', { form, headers: { origin: 'https://evil.example' } })).status, 403);
  assert.deepEqual(await t.query(flow, laptop), { error: 'No authed oidc is found' });
  assert.equal((await browser.fetch('/auth/confirm', { form })).status, 200);

  assert.match((await t.query(flow, { ...laptop, uuid: 'b3RoZXI=' })).error, /another device/);
  const result = await t.query(flow, laptop);
  assert.equal(result.type, 'access_token');
  assert.equal(result.user.name, 'alice');
  assert.deepEqual(result.user.info, {});
  assert.equal(result.user.is_admin, false);
  assert.match((await t.query(flow, laptop)).error, /expired/, 'a token is handed out once');

  const me = await t.call('POST', '/api/currentUser', { token: result.access_token, body: laptop });
  assert.equal(me.data.name, 'alice');
  const stored = t.app.db.get('SELECT hash FROM tokens').hash;
  assert.equal(stored, createHash('sha256').update(result.access_token).digest('hex'));

  await t.call('POST', '/api/logout', { token: result.access_token, body: laptop });
  assert.equal((await t.call('POST', '/api/currentUser', { token: result.access_token, body: laptop })).status, 401);
});

test('cancelling on the confirmation page ends the sign-in', async () => {
  const phone = device('111111112');
  const { result } = await t.signInDevice(PEOPLE.alice, phone, { decision: 'deny' });
  assert.match(result.error, /cancelled/);
  assert.equal(t.app.db.get('SELECT 1 FROM devices WHERE rid = ?', phone.id), undefined);
});

test('a callback in a different browser from the one that opened the link is refused', async () => {
  t.provider.state.next = { person: PEOPLE.alice };
  const flow = await t.startDevice(device('111111113'));
  const first = await new Browser(t.base).fetch(flow.url);
  const back = await fetch(first.location, { redirect: 'manual' });
  const other = await new Browser(t.base).fetch(back.headers.get('location'));
  assert.equal(other.status, 400);
});

test('unverified email, no organization and bad ID tokens are refused', async () => {
  const cases = [
    { person: { ...PEOPLE.alice, email_verified: false } },
    { person: { ...PEOPLE.alice, organization: [] } },
    { person: PEOPLE.alice, forge: true },
    { person: PEOPLE.alice, alg: 'none' },
    { person: PEOPLE.alice, claims: { iss: 'https://evil.example' } },
    { person: PEOPLE.alice, claims: { aud: 'other', azp: 'other' } },
    { person: PEOPLE.alice, claims: { exp: 1 } },
    { person: PEOPLE.alice, claims: { nonce: 'replayed' } },
  ];
  for (const next of cases) {
    const target = device('111111114');
    t.provider.state.next = next;
    const flow = await t.startDevice(target);
    const page = await new Browser(t.base).through(flow.url);
    assert.equal(page.status, 403, JSON.stringify(next));
    assert.ok((await t.query(flow, target)).error);
  }
  assert.equal(t.app.db.get(`SELECT 1 FROM devices WHERE rid = '111111114'`), undefined);
});

test('ALLOWED_ORGS limits which organizations may sign in', async () => {
  const limited = await setup({ ALLOWED_ORGS: 'globex' });
  try {
    const { page } = await limited.signInDevice(PEOPLE.alice, device('1'));
    assert.equal(page.status, 403);
    assert.ok((await limited.signInDevice(PEOPLE.bob, device('2'))).token);
  } finally {
    await limited.close();
  }
});

test('a member of two organizations chooses, and leaving one removes its access', async () => {
  const both = { ...PEOPLE.amy, organization: ['acme', 'globex'] };
  const box = device('111111115');
  const { token } = await t.signInDevice(both, box, { org: 'globex' });
  assert.equal(t.app.db.get('SELECT org FROM devices WHERE rid = ?', box.id).org, 'globex');
  await t.signInPortal(both, 'acme');
  await t.signInPortal(PEOPLE.amy);
  assert.equal((await t.call('GET', '/api/users', { token })).status, 401);
});

test('tokens expire, slide while used, and have an absolute cap', async () => {
  const day = 86400_000;
  const pc = device('111111116');
  const { token } = await t.signInDevice(PEOPLE.alice, pc);
  const check = async () => (await t.call('POST', '/api/currentUser', { token, body: pc })).status;
  for (let i = 0; i < 4; i++) {
    t.advance(6 * day);
    assert.equal(await check(), 200);
  }
  t.advance(7 * day);
  assert.equal(await check(), 401, 'past the 30 day cap despite use');

  const second = await t.signInDevice(PEOPLE.alice, pc);
  assert.ok(second.token);
  t.advance(8 * day);
  assert.equal((await t.call('GET', '/api/peers', { token: second.token })).status, 401, 'idle expiry');
});
