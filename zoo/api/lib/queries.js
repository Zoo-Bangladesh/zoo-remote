// Every read is scoped here: always to the caller's organization, and to the caller's own
// devices and sessions unless the caller is an administrator.

const scope = (user, alias) => user.admin
  ? { where: `${alias}.org = ?`, args: [user.org] }
  : { where: `${alias}.org = ? AND ${alias}.owner_sub = ?`, args: [user.org, user.sub] };

export function queries(db) {
  const deviceSelect = `SELECT d.*, u.username AS owner_username, u.name AS owner_name, g.name AS group_name
    FROM devices d JOIN users u ON u.sub = d.owner_sub
    LEFT JOIN groups g ON g.id = d.group_id AND g.org = d.org`;

  const historyRows = (table, order) => (user, limit = 200) => {
    const s = scope(user, 't');
    return db.all(`SELECT t.*, d.alias, d.hostname FROM ${table} t
      LEFT JOIN devices d ON d.rid = t.rid AND d.org = t.org
      WHERE ${s.where} ORDER BY t.${order} DESC LIMIT ?`, ...s.args, limit);
  };

  return {
    devices(user, { activeOnly = false } = {}) {
      const s = scope(user, 'd');
      const active = activeOnly ? ` AND d.status = 'active'` : '';
      return db.all(`${deviceSelect} WHERE ${s.where}${active} ORDER BY d.rid`, ...s.args);
    },
    device(user, id) {
      const s = scope(user, 'd');
      return db.get(`${deviceSelect} WHERE ${s.where} AND d.id = ?`, ...s.args, id);
    },
    groups(user) {
      if (user.admin) return db.all('SELECT id, name FROM groups WHERE org = ? ORDER BY name', user.org);
      return db.all(`SELECT DISTINCT g.id, g.name FROM groups g JOIN devices d ON d.group_id = g.id
        WHERE g.org = ? AND d.org = g.org AND d.owner_sub = ? AND d.status = 'active' ORDER BY g.name`,
        user.org, user.sub);
    },
    users(user) {
      const own = user.admin ? '' : ' AND u.sub = ?';
      return db.all(`SELECT u.sub, u.username, u.name, u.email,
          (SELECT COUNT(*) FROM devices d WHERE d.owner_sub = u.sub AND d.org = m.org AND d.status = 'active') AS devices
        FROM memberships m JOIN users u ON u.sub = m.sub WHERE m.org = ?${own} ORDER BY u.username`,
        ...(user.admin ? [user.org] : [user.org, user.sub]));
    },
    sessions: historyRows('sessions', 'started'),
    files: historyRows('file_audits', 'at'),
    alarms: historyRows('alarms', 'at'),
  };
}
