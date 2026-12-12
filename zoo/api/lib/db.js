import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  sub TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, email TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memberships (
  org TEXT NOT NULL, sub TEXT NOT NULL REFERENCES users(sub), PRIMARY KEY (org, sub));
CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, org TEXT NOT NULL, name TEXT NOT NULL, UNIQUE (org, name));
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, rid TEXT NOT NULL UNIQUE, uuid TEXT NOT NULL,
  org TEXT NOT NULL, owner_sub TEXT NOT NULL REFERENCES users(sub), status TEXT NOT NULL,
  alias TEXT NOT NULL DEFAULT '', group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
  hostname TEXT NOT NULL DEFAULT '', os TEXT NOT NULL DEFAULT '', cpu TEXT NOT NULL DEFAULT '',
  memory TEXT NOT NULL DEFAULT '', os_user TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '',
  sysinfo_at INTEGER, last_seen INTEGER);
CREATE TABLE IF NOT EXISTS unenrolled (
  rid TEXT NOT NULL, uuid TEXT NOT NULL, info TEXT, seen INTEGER NOT NULL, PRIMARY KEY (rid, uuid));
CREATE TABLE IF NOT EXISTS tokens (
  hash TEXT PRIMARY KEY, sub TEXT NOT NULL, org TEXT NOT NULL, device_ref INTEGER NOT NULL,
  expires INTEGER NOT NULL, max_expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS web_sessions (
  hash TEXT PRIMARY KEY, sub TEXT NOT NULL, org TEXT NOT NULL, csrf TEXT NOT NULL,
  expires INTEGER NOT NULL, max_expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  guid TEXT PRIMARY KEY, org TEXT NOT NULL, owner_sub TEXT NOT NULL, rid TEXT NOT NULL,
  conn_id INTEGER NOT NULL, session_id TEXT NOT NULL DEFAULT '', peer_id TEXT NOT NULL DEFAULT '',
  peer_name TEXT NOT NULL DEFAULT '', conn_type INTEGER, ip TEXT NOT NULL DEFAULT '',
  primary_auth INTEGER, two_factor INTEGER, started INTEGER NOT NULL, ended INTEGER,
  note TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS sessions_org ON sessions (org, started);
CREATE INDEX IF NOT EXISTS sessions_conn ON sessions (rid, conn_id);
CREATE TABLE IF NOT EXISTS file_audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, org TEXT NOT NULL, owner_sub TEXT NOT NULL, rid TEXT NOT NULL,
  peer_id TEXT NOT NULL, peer_name TEXT NOT NULL, direction INTEGER NOT NULL, path TEXT NOT NULL,
  files TEXT NOT NULL, num INTEGER NOT NULL, ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS file_audits_org ON file_audits (org, at);
CREATE TABLE IF NOT EXISTS alarms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, org TEXT NOT NULL, owner_sub TEXT NOT NULL, rid TEXT NOT NULL,
  typ INTEGER NOT NULL, info TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS nonces (
  rid TEXT NOT NULL, nonce TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (rid, nonce));
CREATE TABLE IF NOT EXISTS address_books (
  org TEXT NOT NULL, sub TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL,
  PRIMARY KEY (org, sub));
`;

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  const cache = new Map();
  const prepare = (sql) => {
    let statement = cache.get(sql);
    if (!statement) cache.set(sql, (statement = db.prepare(sql)));
    return statement;
  };
  return {
    get: (sql, ...args) => prepare(sql).get(...args),
    all: (sql, ...args) => prepare(sql).all(...args),
    run: (sql, ...args) => prepare(sql).run(...args),
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}
