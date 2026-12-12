import { createServer } from 'node:http';
import { openDb } from './db.js';
import { HttpError, json, send, rateLimiter } from './http.js';
import { oidcClient } from './oidc.js';
import { accounts as makeAccounts } from './accounts.js';
import { queries as makeQueries } from './queries.js';
import { deviceApi } from './device-api.js';
import { clientApi } from './client-api.js';
import { auth as makeAuth } from './auth.js';
import { portal } from './portal.js';
import { CSS, layout, pages } from './views.js';

export function createApp(config, { now = Date.now } = {}) {
  const db = openDb(config.dbPath);
  const allow = rateLimiter(now);
  const oidc = oidcClient(config, now);
  const accounts = makeAccounts({ config, db, now });
  const queries = makeQueries(db);

  const csp = [
    "default-src 'none'",
    "style-src 'self'",
    'img-src data:',
    // Redirects that follow a form post are also checked, hence the IAM origin.
    `form-action 'self' ${new URL(config.issuer).origin}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join('; ');

  const sendPage = (res, status, body, headers = {}) => send(res, status, body, 'text/html; charset=utf-8', {
    'Content-Security-Policy': csp,
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    ...(config.publicUrl.startsWith('https:') ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
    ...headers,
  });

  const shared = { config, db, now, allow, accounts, queries, oidc, sendPage };
  const auth = makeAuth(shared);
  const device = deviceApi(shared);
  const client = clientApi(shared);
  const portalRoutes = portal({ ...shared, cancelSignIns: auth.cancelFor });

  const api = {
    ...client.routes,
    'GET /api/login-options': (req, res) => json(res, 200, ['oidc/zoo']),
    'POST /api/login': (req, res) =>
      json(res, 200, { error: 'Password sign-in is not available. Use the Zoo sign-in button.' }),
    'POST /api/oidc/auth': auth.start,
    'GET /api/oidc/auth-query': auth.query,
    'POST /api/heartbeat': device.heartbeat,
    'POST /api/sysinfo': device.sysinfo,
    'POST /api/sysinfo_ver': (req, res) => send(res, 200, '1'),
    'POST /api/audit/conn': (req, res) => device.audit(req, res, 'conn'),
    'POST /api/audit/file': (req, res) => device.audit(req, res, 'file'),
    'POST /api/audit/alarm': (req, res) => device.audit(req, res, 'alarm'),
    'GET /auth/device': auth.deviceLink,
    'GET /auth/login': auth.portalLogin,
    'GET /auth/callback': auth.callback,
    'POST /auth/confirm': auth.confirm,
    'POST /auth/org': auth.chooseOrg,
    'GET /style.css': (req, res) => send(res, 200, CSS, 'text/css; charset=utf-8', { 'Cache-Control': 'max-age=300' }),
    'GET /healthz': (req, res) => send(res, 200, 'ok'),
  };

  async function route(req, res) {
    const url = new URL(req.url.replace(/^\/+/, '/'), 'http://internal');
    const handler = api[`${req.method} ${url.pathname}`];
    if (handler) return handler(req, res, url);
    for (const [method, pattern, portalHandler] of portalRoutes) {
      const match = method === req.method && pattern.exec(url.pathname);
      if (match) return portalHandler(req, res, match.slice(1));
    }
    // Includes /api/ab/settings and /api/ab/personal: 404 keeps the client on the legacy address book.
    throw new HttpError(404, 'Not found');
  }

  const server = createServer(async (req, res) => {
    try {
      await route(req, res);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(`${req.method} failed: ${error.stack}`);
      if (res.headersSent) return res.destroy();
      const reason = status === 500 ? 'Something went wrong' : error.message;
      // The rest of an oversized body is not read, so the connection cannot be reused.
      if (status === 413) res.setHeader('Connection', 'close');
      if (req.url.startsWith('/api/')) json(res, status, { error: reason });
      else sendPage(res, status, layout('Request not completed', null, pages.message(reason)));
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;

  return {
    server,
    db,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}
