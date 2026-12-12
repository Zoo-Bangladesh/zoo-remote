import { randomToken, sha256, text } from './util.js';

export function accounts({ config, db, now }) {
  /** Checks the verified ID token claims and returns the identity, or throws a user-facing reason. */
  function identityFromClaims(claims) {
    if (claims.email_verified !== true || typeof claims.email !== 'string') {
      throw new Error('Your Zoo account needs a verified email address.');
    }
    // Keycloak sends either a list of aliases or an object keyed by alias.
    const claim = claims.organization;
    const all = Array.isArray(claim) ? claim
      : claim && typeof claim === 'object' ? Object.keys(claim)
      : typeof claim === 'string' ? [claim] : [];
    const orgs = all.filter((o) => typeof o === 'string' && o && o.length <= 200 && allowedOrg(o));
    if (!orgs.length) throw new Error('Your Zoo account is not a member of an organization with access.');
    return {
      sub: claims.sub,
      email: claims.email.toLowerCase(),
      name: text(claims.name || claims.preferred_username, 100),
      preferred: text(claims.preferred_username, 100),
      orgs,
    };
  }

  const allowedOrg = (org) => !config.allowedOrgs.size || config.allowedOrgs.has(org);

  /** Stores the profile as IAM reports it and drops access to organizations the user has left. */
  function saveIdentity(identity) {
    db.transaction(() => {
      const existing = db.get('SELECT username FROM users WHERE sub = ?', identity.sub);
      let username = existing?.username;
      if (!username) {
        // Never publish an email address as the user name other members can see.
        username = identity.preferred.split('@')[0].replace(/[^\w.\-]/g, '') || 'user';
        if (db.get('SELECT 1 FROM users WHERE username = ?', username)) {
          username += `-${sha256(identity.sub).slice(0, 8)}`;
        }
      }
      const name = identity.name.includes('@') ? username : identity.name || username;
      db.run(`INSERT INTO users (sub, username, name, email) VALUES (?, ?, ?, ?)
        ON CONFLICT (sub) DO UPDATE SET name = excluded.name, email = excluded.email`,
        identity.sub, username, name, identity.email);
      for (const { org } of db.all('SELECT org FROM memberships WHERE sub = ?', identity.sub)) {
        if (!identity.orgs.includes(org)) revokeUser(org, identity.sub, { membership: true });
      }
      for (const org of identity.orgs) {
        db.run('INSERT OR IGNORE INTO memberships (org, sub) VALUES (?, ?)', org, identity.sub);
      }
    });
  }

  function revokeUser(org, sub, { membership = false } = {}) {
    db.run('DELETE FROM tokens WHERE org = ? AND sub = ?', org, sub);
    db.run('DELETE FROM web_sessions WHERE org = ? AND sub = ?', org, sub);
    if (membership) db.run('DELETE FROM memberships WHERE org = ? AND sub = ?', org, sub);
  }

  /**
   * Binds a device (id + uuid) to the user's organization. Returns an error text when another
   * organization or another machine already holds the id.
   */
  function enroll({ rid, uuid, deviceName, deviceOs }, sub, org) {
    return db.transaction(() => {
      const device = db.get('SELECT * FROM devices WHERE rid = ?', rid);
      if (device?.status === 'active' && (device.org !== org || device.uuid !== uuid)) {
        return 'This Device ID is already registered. An administrator of the organization that owns it must revoke it first.';
      }
      const seen = db.get('SELECT info FROM unenrolled WHERE rid = ? AND uuid = ?', rid, uuid);
      const info = seen?.info ? JSON.parse(seen.info) : {};
      if (!device) {
        db.run(`INSERT INTO devices (rid, uuid, org, owner_sub, status, hostname, os)
          VALUES (?, ?, ?, ?, 'active', ?, ?)`, rid, uuid, org, sub, deviceName, deviceOs);
      } else if (device.org !== org || device.uuid !== uuid) {
        // Re-use of a revoked id: nothing from the previous registration carries over.
        db.run(`UPDATE devices SET uuid = ?, org = ?, owner_sub = ?, status = 'active', alias = '',
          group_id = NULL, hostname = ?, os = ?, cpu = '', memory = '', os_user = '', version = '',
          sysinfo_at = NULL, last_seen = NULL WHERE id = ?`, uuid, org, sub, deviceName, deviceOs, device.id);
      } else {
        db.run(`UPDATE devices SET owner_sub = ?, status = 'active' WHERE id = ?`, sub, device.id);
        if (device.owner_sub !== sub) db.run('DELETE FROM tokens WHERE device_ref = ?', device.id);
      }
      if (info.hostname) applySysinfo(rid, info);
      db.run('DELETE FROM unenrolled WHERE rid = ?', rid);
      return null;
    });
  }

  function applySysinfo(rid, info) {
    db.run(`UPDATE devices SET hostname = ?, os = ?, cpu = ?, memory = ?, os_user = ?, version = ?,
      sysinfo_at = ? WHERE rid = ?`,
      info.hostname, info.os, info.cpu, info.memory, info.username, info.version, now(), rid);
  }

  function issueToken(sub, org, deviceRef) {
    const token = randomToken();
    const time = now();
    db.run('DELETE FROM tokens WHERE expires < ? OR (device_ref = ? AND sub = ?)', time, deviceRef, sub);
    db.run('INSERT INTO tokens (hash, sub, org, device_ref, expires, max_expires) VALUES (?, ?, ?, ?, ?, ?)',
      sha256(token), sub, org, deviceRef, time + Math.min(config.tokenTtlMs, config.tokenMaxMs),
      time + config.tokenMaxMs);
    return token;
  }

  const principal = (row) => ({
    sub: row.sub,
    org: row.org,
    username: row.username,
    name: row.name,
    email: row.email,
    admin: config.adminEmails.has(row.email),
  });

  /** Resolves a bearer token on every request, so revocation and expiry apply immediately. */
  function tokenUser(token) {
    if (!token) return null;
    const hash = sha256(token);
    const time = now();
    const row = db.get(`SELECT t.sub, t.org, t.max_expires, u.username, u.name, u.email,
        d.rid AS device_rid, d.id AS device_ref
      FROM tokens t
      JOIN users u ON u.sub = t.sub
      JOIN devices d ON d.id = t.device_ref AND d.status = 'active' AND d.org = t.org
      WHERE t.hash = ? AND t.expires > ?`, hash, time);
    if (!row || !allowedOrg(row.org)) return null;
    db.run('UPDATE tokens SET expires = ? WHERE hash = ?',
      Math.min(time + config.tokenTtlMs, row.max_expires), hash);
    return { ...principal(row), deviceRid: row.device_rid, deviceRef: row.device_ref, hash };
  }

  function createWebSession(sub, org) {
    const token = randomToken();
    const time = now();
    db.run('DELETE FROM web_sessions WHERE expires < ?', time);
    db.run('INSERT INTO web_sessions (hash, sub, org, csrf, expires, max_expires) VALUES (?, ?, ?, ?, ?, ?)',
      sha256(token), sub, org, randomToken(), time + Math.min(config.webIdleMs, config.webMaxMs),
      time + config.webMaxMs);
    return token;
  }

  function webUser(token) {
    if (!token) return null;
    const hash = sha256(token);
    const time = now();
    const row = db.get(`SELECT s.sub, s.org, s.csrf, s.max_expires, u.username, u.name, u.email
      FROM web_sessions s JOIN users u ON u.sub = s.sub WHERE s.hash = ? AND s.expires > ?`, hash, time);
    if (!row || !allowedOrg(row.org)) return null;
    db.run('UPDATE web_sessions SET expires = ? WHERE hash = ?',
      Math.min(time + config.webIdleMs, row.max_expires), hash);
    return { ...principal(row), csrf: row.csrf, hash };
  }

  return { identityFromClaims, saveIdentity, revokeUser, enroll, applySysinfo, issueToken, tokenUser, createWebSession, webUser };
}
