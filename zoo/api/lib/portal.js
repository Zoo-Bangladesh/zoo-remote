import { HttpError, readBody, redirect, parseCookies, cookie } from './http.js';
import { layout, pages } from './views.js';
import { safeEqual, text } from './util.js';

export function portal({ config, db, now, accounts, queries, oidc, sendPage, cancelSignIns }) {
  const currentUser = (req) => accounts.webUser(parseCookies(req).zr_session);
  const clearSession = () => ({ 'Set-Cookie': cookie(config, 'zr_session', '', 0) });
  const show = (res, user, title, body, status = 200) => sendPage(res, status, layout(title, user, body));
  const onlineSince = () => now() - config.onlineMs;

  function requireAdmin(user) {
    if (!user.admin) throw new HttpError(403, 'Administrators only');
  }

  /** Signed-in GET page; anyone else is sent to the sign-in page. */
  const view = (handler) => (req, res, params) => {
    const user = currentUser(req);
    return user ? handler(res, user, params) : redirect(res, '/');
  };

  /** Signed-in form post, protected by the session's CSRF token. */
  const action = (handler) => async (req, res, params) => {
    const user = currentUser(req);
    if (!user) throw new HttpError(401, 'Your session has ended. Sign in again.');
    const origin = req.headers.origin;
    const form = new URLSearchParams(await readBody(req, config.maxBody));
    if ((origin && origin !== new URL(config.publicUrl).origin) || !safeEqual(form.get('csrf'), user.csrf)) {
      throw new HttpError(403, 'Request could not be verified. Reload the page and try again.');
    }
    return handler(res, user, form, params);
  };

  function ownDevice(user, id) {
    const device = queries.device(user, Number(id));
    if (!device) throw new HttpError(404, 'Device not found');
    return device;
  }

  function ownGroup(user, id) {
    requireAdmin(user);
    const group = db.get('SELECT * FROM groups WHERE id = ? AND org = ?', Number(id), user.org);
    if (!group) throw new HttpError(404, 'Group not found');
    return group;
  }

  function groupName(user, form, exceptId = 0) {
    const name = text(form.get('name'), 100).trim();
    if (!name) throw new HttpError(400, 'Group name is required');
    if (db.get('SELECT 1 FROM groups WHERE org = ? AND name = ? AND id != ?', user.org, name, exceptId)) {
      throw new HttpError(409, 'A group with that name already exists');
    }
    return name;
  }

  return [
    ['GET', /^\/$/, (req, res) => {
      const user = currentUser(req);
      if (!user) return show(res, null, 'Sign in', pages.signIn());
      show(res, user, 'Devices', pages.devices(user, queries.devices(user), onlineSince()));
    }],
    ['GET', /^\/support$/, (req, res) => show(res, currentUser(req), 'Support', pages.support(config))],
    ['GET', /^\/devices\/(\d+)$/, view((res, user, [id]) => {
      const device = ownDevice(user, id);
      show(res, user, device.alias || device.hostname || device.rid,
        pages.device(user, device, user.admin ? queries.groups(user) : [], onlineSince()));
    })],
    ['POST', /^\/devices\/(\d+)$/, action((res, user, form, [id]) => {
      const device = ownDevice(user, id);
      if (device.status !== 'active') throw new HttpError(409, 'This device has been revoked');
      let groupId = device.group_id;
      if (form.has('group')) {
        groupId = form.get('group') ? ownGroup(user, form.get('group')).id : null;
      }
      db.run('UPDATE devices SET alias = ?, group_id = ? WHERE id = ? AND org = ?',
        text(form.get('alias'), 100).trim(), groupId, device.id, user.org);
      redirect(res, `/devices/${device.id}`);
    })],
    ['POST', /^\/devices\/(\d+)\/revoke$/, action((res, user, form, [id]) => {
      requireAdmin(user);
      const device = ownDevice(user, id);
      if (form.get('confirm') !== 'yes') throw new HttpError(400, 'Tick the box to confirm');
      db.transaction(() => {
        db.run(`UPDATE devices SET status = 'revoked', group_id = NULL WHERE id = ? AND org = ?`, device.id, user.org);
        db.run('DELETE FROM tokens WHERE device_ref = ?', device.id);
      });
      redirect(res, `/devices/${device.id}`);
    })],
    ['GET', /^\/groups$/, view((res, user) => show(res, user, 'Device groups', pages.groups(user, queries.groups(user))))],
    ['POST', /^\/groups$/, action((res, user, form) => {
      requireAdmin(user);
      db.run('INSERT INTO groups (org, name) VALUES (?, ?)', user.org, groupName(user, form));
      redirect(res, '/groups');
    })],
    ['POST', /^\/groups\/(\d+)$/, action((res, user, form, [id]) => {
      const group = ownGroup(user, id);
      db.run('UPDATE groups SET name = ? WHERE id = ?', groupName(user, form, group.id), group.id);
      redirect(res, '/groups');
    })],
    ['POST', /^\/groups\/(\d+)\/delete$/, action((res, user, form, [id]) => {
      db.run('DELETE FROM groups WHERE id = ?', ownGroup(user, id).id);
      redirect(res, '/groups');
    })],
    ['GET', /^\/history$/, view((res, user) => {
      const online = new Set(queries.devices(user)
        .filter((d) => d.status === 'active' && d.last_seen > onlineSince()).map((d) => d.rid));
      show(res, user, 'Session history', pages.history(user, queries.sessions(user), queries.alarms(user), online));
    })],
    ['GET', /^\/files$/, view((res, user) => show(res, user, 'File transfers', pages.files(queries.files(user))))],
    ['GET', /^\/users$/, view((res, user) => {
      requireAdmin(user);
      show(res, user, 'Users', pages.users(user, queries.users(user)));
    })],
    ['POST', /^\/users\/revoke$/, action((res, user, form) => {
      requireAdmin(user);
      const target = queries.users(user).find((u) => u.username === form.get('username'));
      if (!target) throw new HttpError(404, 'User not found');
      accounts.revokeUser(user.org, target.sub);
      cancelSignIns(target.sub, user.org);
      redirect(res, '/users');
    })],
    ['GET', /^\/account$/, view((res, user) => show(res, user, 'Account', pages.account(user)))],
    ['POST', /^\/signout$/, action((res, user) => {
      db.run('DELETE FROM web_sessions WHERE hash = ?', user.hash);
      sendPage(res, 200, layout('Signed out', null, pages.message(
        'You are signed out of this portal. Your Zoo IAM sign-in and your apps are unchanged.')), clearSession());
    })],
    ['POST', /^\/signout\/all$/, action(async (res, user) => {
      db.run('DELETE FROM tokens WHERE sub = ?', user.sub);
      db.run('DELETE FROM web_sessions WHERE sub = ?', user.sub);
      cancelSignIns(user.sub);
      let location = null;
      try {
        location = await oidc.endSessionUrl();
      } catch (error) {
        console.error(`IAM sign-out unavailable: ${error.message}`);
      }
      if (location) return redirect(res, location, clearSession());
      sendPage(res, 502, layout('Signed out of Zoo Remote', null, pages.message(
        'All Zoo Remote sessions are ended, but Zoo IAM could not be reached to end your sign-in there.')), clearSession());
    })],
  ];
}
