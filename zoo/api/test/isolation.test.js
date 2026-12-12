import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, PEOPLE, device } from './helpers.js';

let t;
let alice, amy, admin, bob, boss;
const a = device('200000001', undefined, 'alice-pc');
const m = device('200000002', undefined, 'amy-pc');
const r = device('200000003', undefined, 'admin-pc');
const b = device('200000004', undefined, 'bob-pc');
const o = device('200000005', undefined, 'boss-pc');

before(async () => {
  t = await setup({ RATE_SIGNIN_PER_MIN: '1000' });
  alice = (await t.signInDevice(PEOPLE.alice, a)).token;
  amy = (await t.signInDevice(PEOPLE.amy, m)).token;
  admin = (await t.signInDevice(PEOPLE.admin, r)).token;
  bob = (await t.signInDevice(PEOPLE.bob, b)).token;
  boss = (await t.signInDevice(PEOPLE.boss, o)).token;
});
after(async () => { await t.close(); });

const ids = async (token) => (await t.call('GET', '/api/peers?current=1&pageSize=100&accessible=&status=1', { token })).data.data.map((p) => p.id);
const rowOf = (d) => t.app.db.get('SELECT * FROM devices WHERE rid = ?', d.id);

test('peers and users are limited to the organization, and to yourself unless admin', async () => {
  assert.deepEqual(await ids(alice), [a.id]);
  assert.deepEqual(await ids(admin), [a.id, m.id, r.id]);
  assert.deepEqual(await ids(boss), [b.id, o.id]);
  const users = (await t.call('GET', '/api/users', { token: admin })).data;
  assert.deepEqual(users.data.map((u) => u.name), ['alice', 'amy', 'root']);
  assert.ok(!JSON.stringify(users).includes('@'), 'no email addresses in the member list');
  assert.equal((await t.call('GET', '/api/users', { token: alice })).data.total, 1);
  const peer = (await t.call('GET', '/api/peers', { token: alice })).data.data[0];
  assert.equal(peer.user_name, 'alice');
  const paged = (await t.call('GET', '/api/users?current=2&pageSize=2', { token: admin })).data;
  assert.deepEqual([paged.total, paged.data.length], [3, 1]);
});

test('portal pages and actions cannot cross organizations or roles', async () => {
  const bossWeb = await t.signInPortal(PEOPLE.boss);
  const aliceWeb = await t.signInPortal(PEOPLE.alice);
  const adminWeb = await t.signInPortal(PEOPLE.admin);
  const aDevice = rowOf(a).id;

  const home = (await bossWeb.fetch('/')).body;
  assert.ok(home.includes(b.id) && !home.includes(a.id));
  const csrf = await bossWeb.csrf('/account');
  assert.equal((await bossWeb.fetch(`/devices/${aDevice}`)).status, 404);
  assert.equal((await bossWeb.fetch(`/devices/${aDevice}`, { form: { csrf, alias: 'x' } })).status, 404);
  assert.equal((await bossWeb.fetch(`/devices/${aDevice}/revoke`, { form: { csrf, confirm: 'yes' } })).status, 404);
  assert.equal((await bossWeb.fetch('/users/revoke', { form: { csrf, username: 'alice' } })).status, 404);

  const adminCsrf = await adminWeb.csrf('/account');
  assert.equal((await adminWeb.fetch('/groups', { form: { csrf: adminCsrf, name: 'Finance' } })).status, 303);
  const group = t.app.db.get(`SELECT id FROM groups WHERE name = 'Finance'`).id;
  assert.equal((await bossWeb.fetch(`/groups/${group}`, { form: { csrf, name: 'mine' } })).status, 404);
  assert.equal((await bossWeb.fetch(`/groups/${group}/delete`, { form: { csrf } })).status, 404);
  assert.equal((await bossWeb.fetch(`/devices/${rowOf(b).id}`, { form: { csrf, alias: '', group: String(group) } })).status, 404);
  assert.ok(!(await bossWeb.fetch('/groups')).body.includes('Finance'));

  const memberCsrf = await aliceWeb.csrf('/account');
  const home2 = (await aliceWeb.fetch('/')).body;
  assert.ok(home2.includes(a.id) && !home2.includes(m.id));
  assert.equal((await aliceWeb.fetch(`/devices/${rowOf(m).id}`)).status, 404);
  assert.equal((await aliceWeb.fetch('/users')).status, 403);
  assert.equal((await aliceWeb.fetch('/groups', { form: { csrf: memberCsrf, name: 'x' } })).status, 403);
  assert.equal((await aliceWeb.fetch(`/devices/${aDevice}/revoke`, { form: { csrf: memberCsrf, confirm: 'yes' } })).status, 403);
  assert.equal((await aliceWeb.fetch(`/devices/${aDevice}`, { form: { csrf: memberCsrf, alias: 'x', group: String(group) } })).status, 403);
  assert.equal((await aliceWeb.fetch(`/devices/${aDevice}`, { form: { csrf: 'forged', alias: 'x' } })).status, 403);

  // Admin assigns the group; the member's client then sees it.
  assert.equal((await adminWeb.fetch(`/devices/${aDevice}`, { form: { csrf: adminCsrf, alias: 'Desk 1', group: String(group) } })).status, 303);
  assert.deepEqual((await t.call('GET', '/api/device-group/accessible', { token: alice })).data.data, [{ name: 'Finance' }]);
  assert.equal((await t.call('GET', '/api/device-group/accessible', { token: boss })).data.total, 0);
  assert.equal((await t.call('GET', '/api/peers', { token: alice })).data.data[0].device_group_name, 'Finance');
  assert.equal((await adminWeb.fetch(`/groups/${group}`, { form: { csrf: adminCsrf, name: 'Accounts' } })).status, 303);
  assert.equal((await adminWeb.fetch(`/groups/${group}/delete`, { form: { csrf: adminCsrf } })).status, 303);
  assert.equal(rowOf(a).group_id, null);
});

test('address books are private to the user', async () => {
  assert.equal((await t.call('GET', '/api/ab', { token: alice })).text, 'null');
  const data = JSON.stringify({ tags: [], peers: [{ id: '999' }] });
  const saved = await t.call('POST', '/api/ab', { token: alice, body: { data } });
  assert.deepEqual([saved.status, saved.text], [200, '']);
  assert.equal((await t.call('GET', '/api/ab', { token: alice })).data.data, data);
  assert.equal((await t.call('GET', '/api/ab', { token: admin })).text, 'null');
  assert.equal((await t.call('GET', '/api/ab', { token: bob })).text, 'null');
});

test('another organization or machine cannot take over an enrolled device', async () => {
  const taken = await t.signInDevice(PEOPLE.bob, a);
  assert.equal(taken.confirmed.status, 409);
  assert.match(taken.result.error, /already registered/);
  const impostor = await t.signInDevice(PEOPLE.amy, device(a.id, 'aW1wb3N0b3I='));
  assert.equal(impostor.confirmed.status, 409);

  // Unauthenticated calls cannot change ownership either.
  await t.call('POST', '/api/sysinfo', { body: { id: a.id, uuid: 'aW1wb3N0b3I=', hostname: 'evil' } });
  await t.call('POST', '/api/heartbeat', { body: { id: a.id, uuid: 'aW1wb3N0b3I=' } });
  assert.equal(rowOf(a).org, 'acme');
  assert.equal(rowOf(a).uuid, a.uuid);
  assert.notEqual(rowOf(a).hostname, 'evil');
});

test('admin revocation takes effect at once and releases the Device ID', async () => {
  const beat = () => t.call('POST', '/api/heartbeat', { body: { id: a.id, uuid: a.uuid, conns: [7, 9] } });
  assert.equal((await beat()).data.disconnect, undefined);
  const adminWeb = await t.signInPortal(PEOPLE.admin);
  const csrf = await adminWeb.csrf('/account');
  const id = rowOf(a).id;
  assert.equal((await adminWeb.fetch(`/devices/${id}/revoke`, { form: { csrf } })).status, 400);
  assert.equal((await adminWeb.fetch(`/devices/${id}/revoke`, { form: { csrf, confirm: 'yes' } })).status, 303);

  assert.equal((await t.call('GET', '/api/peers', { token: alice })).status, 401);
  assert.deepEqual((await beat()).data, { disconnect: [7, 9] });
  const wrong = await t.call('POST', '/api/heartbeat', { body: { id: a.id, uuid: 'd3Jvbmc=', conns: [7] } });
  assert.deepEqual(wrong.data, {});
  assert.ok(!(await ids(admin)).includes(a.id));

  assert.ok((await t.signInDevice(PEOPLE.bob, a)).token);
  assert.equal(rowOf(a).org, 'globex');
  assert.equal(rowOf(a).alias, '', 'nothing carries over to the new organization');
});

test("revoking a user's sessions ends app and portal access", async () => {
  const amyWeb = await t.signInPortal(PEOPLE.amy);
  const adminWeb = await t.signInPortal(PEOPLE.admin);
  const csrf = await adminWeb.csrf('/account');
  assert.equal((await adminWeb.fetch('/users/revoke', { form: { csrf, username: 'amy' } })).status, 303);
  assert.equal((await t.call('GET', '/api/peers', { token: amy })).status, 401);
  assert.ok((await amyWeb.fetch('/')).body.includes('Sign in with Zoo'));
});

test('local sign-out and sign-out everywhere', async () => {
  const one = await t.signInPortal(PEOPLE.boss);
  const two = await t.signInPortal(PEOPLE.boss);
  await one.fetch('/signout', { form: { csrf: await one.csrf('/account') } });
  assert.ok((await one.fetch('/')).body.includes('Sign in with Zoo'));
  assert.ok((await two.fetch('/')).body.includes('Your devices') || (await two.fetch('/')).body.includes('All devices'));
  assert.equal((await t.call('GET', '/api/peers', { token: boss })).status, 200);

  const out = await two.fetch('/signout/all', { form: { csrf: await two.csrf('/account') } });
  assert.equal(out.status, 303);
  const target = new URL(out.location);
  assert.equal(target.pathname, '/realms/zoo/logout');
  assert.equal(target.searchParams.get('post_logout_redirect_uri'), `${t.base}/`);
  assert.equal((await t.call('GET', '/api/peers', { token: boss })).status, 401);
  assert.equal((await t.call('GET', '/api/peers', { token: bob })).status, 200);
});
