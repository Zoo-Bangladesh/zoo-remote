import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, PEOPLE, device } from './helpers.js';

let t;
let owner, controller, stranger;
const host = device('300000001', undefined, 'host-pc');
const viewer = device('300000002', undefined, 'viewer-pc');
const other = device('300000003');
// Larger than 2^53: must survive as the exact digits.
const SESSION = '18446744073709551557';

before(async () => {
  t = await setup();
  owner = (await t.signInDevice(PEOPLE.alice, host)).token;
  controller = (await t.signInDevice(PEOPLE.amy, viewer)).token;
  stranger = (await t.signInDevice(PEOPLE.bob, other)).token;
});
after(async () => { await t.close(); });

const post = (kind, body) => t.call('POST', `/api/audit/${kind}`, {
  raw: JSON.stringify({ id: host.id, uuid: host.uuid, ...body }).replace('"__SID__"', SESSION),
});
const stored = (response) => assert.deepEqual([response.status, response.text], [200, '']);
const active = async (token) => (await t.call('GET',
  `/api/audit/conn/active?id=${host.id}&session_id=${SESSION}&conn_type=0`, { token })).data;

test('connection, note, file and alarm audit', async () => {
  stored(await post('conn', { action: 'new', ip: '192.0.2.1', conn_id: 5, session_id: 0, nonce: 'n1' }));
  const authed = { peer: [viewer.id, 'viewer'], type: 0, primary_auth: 1, conn_id: 5, session_id: '__SID__', nonce: 'n2' };
  stored(await post('conn', authed));
  stored(await post('conn', authed)); // retried post
  assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM sessions').n, 1);
  assert.equal(t.app.db.get('SELECT session_id FROM sessions').session_id, SESSION);

  const guid = await active(controller);
  assert.equal(typeof guid, 'string');
  assert.ok(guid.length > 10);
  assert.equal(await active(owner), guid);
  assert.equal(await active(stranger), '');

  const put = (token) => t.call('PUT', '/api/audit', { token, body: { guid, note: 'fixed printer' } });
  assert.equal((await put(stranger)).status, 404);
  assert.equal((await put()).status, 401);
  assert.equal((await put(controller)).status, 200);

  // The in-session note carries no uuid; only the exact session id matches.
  const note = (sid, text) => t.call('POST', '/api/audit/conn', { raw: `{"id":"${host.id}","session_id":${sid},"note":"${text}"}` });
  stored(await note('12345', 'wrong session'));
  assert.equal(t.app.db.get('SELECT note FROM sessions').note, 'fixed printer');
  stored(await note(SESSION, 'from the session'));
  assert.equal(t.app.db.get('SELECT note FROM sessions').note, 'from the session');

  stored(await post('file', {
    peer_id: viewer.id, conn_id: 5, type: 1, path: '/tmp/in', is_file: false, nonce: 'f1',
    info: JSON.stringify({ ip: '192.0.2.1', name: 'viewer', num: 2, files: [['report.pdf', 10], ['b.txt', 1]] }),
  }));
  stored(await post('alarm', { typ: 9, conn_id: 5, info: JSON.stringify({ message: 'scope violation' }), nonce: 'a1' }));
  stored(await post('conn', { action: 'close', conn_id: 5, session_id: '__SID__', nonce: 'n3' }));
  assert.ok(t.app.db.get('SELECT ended FROM sessions').ended);

  const web = await t.signInPortal(PEOPLE.alice);
  const history = (await web.fetch('/history')).body;
  for (const shown of ['from the session', 'Remote desktop', viewer.id, 'scope violation']) assert.ok(history.includes(shown), shown);
  assert.ok((await web.fetch('/files')).body.includes('report.pdf'));

  const outsider = await t.signInPortal(PEOPLE.bob);
  assert.ok((await outsider.fetch('/history')).body.includes('No sessions recorded'));
  assert.ok((await outsider.fetch('/files')).body.includes('No file transfers recorded'));
  const member = await t.signInPortal(PEOPLE.amy);
  assert.ok((await member.fetch('/history')).body.includes('No sessions recorded'), 'members see only their own devices');
  const admin = await t.signInPortal(PEOPLE.admin);
  assert.ok((await admin.fetch('/files')).body.includes('report.pdf'));
});

test('audit needs a matching id and uuid', async () => {
  const forged = await t.call('POST', '/api/audit/conn', { body: { id: host.id, uuid: 'd3Jvbmc=', action: 'new', conn_id: 1 } });
  assert.equal(forged.status, 403);
  const unknown = await t.call('POST', '/api/audit/file', { body: { id: '999999999', uuid: 'eA==', conn_id: 1 } });
  assert.equal(unknown.status, 403);
});

test('sysinfo keeps only listed fields; heartbeat marks online and asks for missing sysinfo', async () => {
  const beat = () => t.call('POST', '/api/heartbeat', { body: { id: host.id, uuid: host.uuid, ver: 1, modified_at: 0 } });
  assert.deepEqual((await beat()).data, { sysinfo: true });
  const up = await t.call('POST', '/api/sysinfo', { body: {
    id: host.id, uuid: host.uuid, hostname: 'HOST', os: 'linux / Ubuntu', cpu: 'c', memory: '8GB', username: 'al',
    version: '1.5.3', 'preset-address-book-password': 'hunter2-secret',
  } });
  assert.equal(up.text, 'SYSINFO_UPDATED');
  assert.deepEqual((await beat()).data, {});
  const row = t.app.db.get('SELECT * FROM devices WHERE rid = ?', host.id);
  assert.equal(row.hostname, 'HOST');
  assert.ok(!JSON.stringify(row).includes('hunter2'));
  const web = await t.signInPortal(PEOPLE.alice);
  assert.ok((await web.fetch('/')).body.includes('>Online<'));
  t.advance(60_000);
  assert.ok((await web.fetch('/')).body.includes('>Offline<'));
});

test('sysinfo sent before sign-in is applied at enrollment', async () => {
  const fresh = device('300000009');
  await t.call('POST', '/api/sysinfo', { body: { id: fresh.id, uuid: fresh.uuid, hostname: 'early', os: 'windows / 11' } });
  await t.signInDevice(PEOPLE.alice, fresh);
  assert.equal(t.app.db.get('SELECT hostname FROM devices WHERE rid = ?', fresh.id).hostname, 'early');
  assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM unenrolled WHERE rid = ?', fresh.id).n, 0);
});
