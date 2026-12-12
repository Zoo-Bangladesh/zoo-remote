// Calls the client makes without a token. They are trusted only as far as the id + uuid pair:
// nothing here creates, moves or re-assigns a registration.
import { randomUUID } from 'node:crypto';
import { HttpError, json, readJson, send, clientIp } from './http.js';
import { int, text, validDeviceId, validUuid } from './util.js';

const sysinfoFields = (body) => ({
  hostname: text(body.hostname, 100),
  os: text(body.os, 150),
  cpu: text(body.cpu, 150),
  memory: text(body.memory, 30),
  username: text(body.username, 100),
  version: text(body.version, 30),
});

export function deviceApi({ config, db, now, allow, accounts }) {
  async function deviceRequest(req) {
    const ip = clientIp(config, req);
    if (!allow(`dev-ip:${ip}`, config.limits.devicePerIp)) throw new HttpError(429, 'Too many requests');
    const body = await readJson(req, config.maxBody);
    if (!validDeviceId(body.id) || !validUuid(body.uuid)) throw new HttpError(400, 'Invalid device identity');
    const found = db.get('SELECT * FROM devices WHERE rid = ?', body.id);
    const device = found && found.uuid === body.uuid ? found : null;
    // Keyed by address too, so a stranger cannot use up a device's allowance.
    if (!allow(`dev-id:${ip}:${body.id}`, config.limits.devicePerId)) throw new HttpError(429, 'Too many requests');
    return { ip, body, device, taken: !!found && !device };
  }

  /** Returns false when the record was refused by a limit. */
  function rememberUnenrolled(ip, body, info) {
    db.run('DELETE FROM unenrolled WHERE seen < ?', now() - 86400_000);
    const stored = info ? JSON.stringify(info) : null;
    const known = db.run('UPDATE unenrolled SET seen = ?, info = COALESCE(?, info) WHERE rid = ? AND uuid = ?',
      now(), stored, body.id, body.uuid);
    if (known.changes) return true;
    if (db.get('SELECT COUNT(*) AS n FROM unenrolled').n >= config.maxUnenrolled) return false;
    if (!allow(`unenrolled:${ip}`, config.limits.newUnenrolledPerIp)) return false;
    db.run('INSERT INTO unenrolled (rid, uuid, info, seen) VALUES (?, ?, ?, ?)', body.id, body.uuid, stored, now());
    return true;
  }

  /** Records the audit nonce; false means this post was already stored. */
  function firstTime(rid, nonce) {
    if (typeof nonce !== 'string' || !nonce) return true;
    db.run('DELETE FROM nonces WHERE at < ?', now() - 86400_000);
    return db.run('INSERT OR IGNORE INTO nonces (rid, nonce, at) VALUES (?, ?, ?)', rid, text(nonce, 64), now()).changes > 0;
  }

  const openSession = (device, connId) => db.get(
    'SELECT guid FROM sessions WHERE rid = ? AND org = ? AND conn_id = ? AND ended IS NULL ORDER BY started DESC LIMIT 1',
    device.rid, device.org, connId);

  function startSession(device, connId, ip) {
    db.run('UPDATE sessions SET ended = ? WHERE rid = ? AND conn_id = ? AND ended IS NULL', now(), device.rid, connId);
    const guid = randomUUID();
    db.run('INSERT INTO sessions (guid, org, owner_sub, rid, conn_id, ip, started) VALUES (?, ?, ?, ?, ?, ?, ?)',
      guid, device.org, device.owner_sub, device.rid, connId, ip, now());
    return { guid };
  }

  /** A note sent during a session carries no uuid; the random session id is what authorizes it. */
  async function note(res, ip, body) {
    if (!allow(`note:${ip}`, config.limits.notePerIp)) throw new HttpError(429, 'Too many requests');
    const sessionId = text(body.session_id, 20);
    if (validDeviceId(body.id) && sessionId && sessionId !== '0') {
      db.run(`UPDATE sessions SET note = ? WHERE rid = ? AND session_id = ? AND started > ?
        AND EXISTS (SELECT 1 FROM devices d WHERE d.rid = sessions.rid AND d.org = sessions.org AND d.status = 'active')`,
        text(body.note, 1000), body.id, sessionId, now() - 86400_000);
    }
    send(res, 200);
  }

  function connAudit(device, body) {
    const connId = int(body.conn_id);
    if (connId === null) throw new HttpError(400, 'Invalid conn_id');
    const open = openSession(device, connId);
    if (body.action === 'close') {
      if (open) db.run('UPDATE sessions SET ended = ? WHERE guid = ?', now(), open.guid);
    } else if (body.action === 'new') {
      startSession(device, connId, text(body.ip, 64));
    } else if (Array.isArray(body.peer)) {
      const { guid } = open ?? startSession(device, connId, '');
      db.run(`UPDATE sessions SET peer_id = ?, peer_name = ?, conn_type = ?, session_id = ?,
        primary_auth = ?, two_factor = ? WHERE guid = ?`,
        text(body.peer[0], 64), text(body.peer[1], 100), int(body.type), text(body.session_id, 20),
        int(body.primary_auth), int(body.two_factor), guid);
    }
  }

  function parseInfo(value) {
    try {
      const info = JSON.parse(value);
      return info && typeof info === 'object' ? info : {};
    } catch {
      return {};
    }
  }

  function fileAudit(device, body) {
    const info = parseInfo(body.info);
    const files = (Array.isArray(info.files) ? info.files : []).slice(0, 10)
      .map((f) => [text(f?.[0], 300), int(f?.[1]) ?? 0]);
    db.run(`INSERT INTO file_audits (org, owner_sub, rid, peer_id, peer_name, direction, path, files, num, ip, at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      device.org, device.owner_sub, device.rid, text(body.peer_id, 64), text(info.name, 100),
      body.type === 1 ? 1 : 0, text(body.path, 500), JSON.stringify(files), int(info.num) ?? files.length,
      text(info.ip, 64), now());
  }

  function alarmAudit(device, body) {
    const info = parseInfo(body.info);
    const detail = ['id', 'name', 'ip', 'conn_type', 'message']
      .filter((k) => info[k]).map((k) => `${k}: ${text(info[k], 100)}`).join(', ');
    db.run('INSERT INTO alarms (org, owner_sub, rid, typ, info, at) VALUES (?, ?, ?, ?, ?, ?)',
      device.org, device.owner_sub, device.rid, int(body.typ) ?? -1, detail, now());
  }

  const audits = { conn: connAudit, file: fileAudit, alarm: alarmAudit };

  return {
    async heartbeat(req, res) {
      const { ip, body, device, taken } = await deviceRequest(req);
      if (!device) {
        if (!taken) rememberUnenrolled(ip, body, null);
        return json(res, 200, {});
      }
      if (device.status === 'revoked') {
        const conns = (Array.isArray(body.conns) ? body.conns : [])
          .filter((c) => Number.isInteger(c) && Math.abs(c) < 2 ** 31).slice(0, 1000);
        return json(res, 200, conns.length ? { disconnect: conns } : {});
      }
      db.run('UPDATE devices SET last_seen = ? WHERE id = ?', now(), device.id);
      // Ask the client to upload sysinfo again if we never stored it.
      return json(res, 200, device.sysinfo_at === null ? { sysinfo: true } : {});
    },

    async sysinfo(req, res) {
      const { ip, body, device, taken } = await deviceRequest(req);
      // Only the listed fields are kept; preset-* values (which can hold a password) are dropped.
      const info = sysinfoFields(body);
      if (device?.status === 'active') accounts.applySysinfo(device.rid, info);
      else if (!device && !taken && !rememberUnenrolled(ip, body, info)) {
        return send(res, 429, 'RATE_LIMITED');
      }
      send(res, 200, 'SYSINFO_UPDATED');
    },

    async audit(req, res, kind) {
      const ip = clientIp(config, req);
      // send_note posts {id, session_id, note} to the conn audit URL.
      const peek = await readJson(req, config.maxBody);
      if (kind === 'conn' && peek.uuid === undefined && typeof peek.note === 'string') {
        return note(res, ip, peek);
      }
      if (!allow(`dev-ip:${ip}`, config.limits.devicePerIp)) throw new HttpError(429, 'Too many requests');
      const device = validDeviceId(peek.id) && validUuid(peek.uuid)
        ? db.get('SELECT * FROM devices WHERE rid = ? AND uuid = ?', peek.id, peek.uuid) : null;
      // A revoked device may still report that its sessions ended, and nothing else.
      const closing = kind === 'conn' && peek.action === 'close';
      if (!device || (device.status !== 'active' && !closing)) throw new HttpError(403, 'Device is not registered');
      if (!allow(`dev-id:${ip}:${device.rid}`, config.limits.devicePerId)) throw new HttpError(429, 'Too many requests');
      db.transaction(() => {
        if (firstTime(device.rid, peek.nonce)) audits[kind](device, peek);
      });
      // The client treats only an empty 2xx body as stored.
      send(res, 200);
    },
  };
}
