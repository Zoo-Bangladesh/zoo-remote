// Calls the client makes with "Authorization: Bearer <token>".
import { HttpError, json, readJson, send } from './http.js';
import { int, text } from './util.js';

const userPayload = (user, extra = {}) => ({
  name: user.username,
  display_name: user.name,
  avatar: '',
  note: '',
  status: 1,
  info: {},
  is_admin: user.admin,
  ...extra,
});

export function clientApi({ config, db, now, accounts, queries }) {
  function authenticate(req) {
    const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(req.headers.authorization ?? '');
    const user = accounts.tokenUser(match?.[1]);
    if (!user) throw new HttpError(401, 'Unauthorized');
    return user;
  }

  function page(res, url, rows) {
    const size = Math.min(Math.max(Number(url.searchParams.get('pageSize')) || 100, 1), 100);
    const current = Math.max(Number(url.searchParams.get('current')) || 1, 1);
    json(res, 200, { total: rows.length, data: rows.slice((current - 1) * size, current * size) });
  }

  /** A session note may be written by the controlling device, the device owner or an admin. */
  const mayTouch = (user, session) =>
    user.admin || session.owner_sub === user.sub || session.peer_id === user.deviceRid;

  const routes = {
    'POST /api/currentUser': (req, res, url, user) => json(res, 200, userPayload(user, { email: user.email })),

    'POST /api/logout': (req, res, url, user) => {
      db.run('DELETE FROM tokens WHERE hash = ?', user.hash);
      json(res, 200, {});
    },

    'GET /api/users': (req, res, url, user) =>
      // No email or other contact data about members is sent to the client.
      page(res, url, queries.users(user).map((u) => userPayload(
        { ...u, admin: config.adminEmails.has(u.email) }))),

    'GET /api/peers': (req, res, url, user) =>
      page(res, url, queries.devices(user, { activeOnly: true }).map((d) => ({
        id: d.rid,
        info: { username: d.os_user, os: d.os, device_name: d.alias || d.hostname },
        status: 1,
        user: d.owner_username,
        user_name: d.owner_username,
        device_group_name: d.group_name ?? '',
        note: '',
      }))),

    'GET /api/device-group/accessible': (req, res, url, user) =>
      page(res, url, queries.groups(user).map((g) => ({ name: g.name }))),

    'GET /api/ab': (req, res, url, user) => {
      const book = db.get('SELECT data, updated FROM address_books WHERE org = ? AND sub = ?', user.org, user.sub);
      if (!book) return send(res, 200, 'null', 'application/json');
      json(res, 200, { updated_at: new Date(book.updated).toISOString(), data: book.data, licensed_devices: 0 });
    },

    'POST /api/ab': async (req, res, url, user) => {
      const body = await readJson(req, config.maxAbBody);
      if (typeof body.data !== 'string') throw new HttpError(400, 'Missing address book data');
      db.run(`INSERT INTO address_books (org, sub, data, updated) VALUES (?, ?, ?, ?)
        ON CONFLICT (org, sub) DO UPDATE SET data = excluded.data, updated = excluded.updated`,
        user.org, user.sub, body.data, now());
      send(res, 200);
    },

    'GET /api/audit/conn/active': (req, res, url, user) => {
      const sessionId = url.searchParams.get('session_id') ?? '';
      const session = db.get(`SELECT * FROM sessions WHERE org = ? AND rid = ? AND session_id = ?
        AND conn_type = ? AND ended IS NULL ORDER BY started DESC LIMIT 1`,
        user.org, url.searchParams.get('id') ?? '', sessionId, int(Number(url.searchParams.get('conn_type'))));
      json(res, 200, session && sessionId !== '0' && mayTouch(user, session) ? session.guid : '');
    },

    'PUT /api/audit': async (req, res, url, user) => {
      const body = await readJson(req, config.maxBody);
      const session = db.get('SELECT * FROM sessions WHERE guid = ? AND org = ?', text(body.guid, 64), user.org);
      if (!session || !mayTouch(user, session)) throw new HttpError(404, 'Session not found');
      db.run('UPDATE sessions SET note = ? WHERE guid = ?', text(body.note, 1000), session.guid);
      json(res, 200, {});
    },
  };

  return {
    routes: Object.fromEntries(Object.entries(routes).map(([key, handler]) =>
      [key, (req, res, url) => handler(req, res, url, authenticate(req))])),
  };
}
