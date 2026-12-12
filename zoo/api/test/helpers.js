import { createServer } from 'node:http';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../lib/app.js';
import { loadConfig } from '../lib/config.js';

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

const listen = async (server) => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
};

export const PEOPLE = {
  alice: { sub: 'sub-alice', preferred_username: 'alice', name: 'Alice', email: 'alice@example.test', email_verified: true, organization: ['acme'] },
  amy: { sub: 'sub-amy', preferred_username: 'amy', name: 'Amy', email: 'amy@example.test', email_verified: true, organization: ['acme'] },
  admin: { sub: 'sub-admin', preferred_username: 'root', name: 'Acme Admin', email: 'admin@example.test', email_verified: true, organization: { acme: {} } },
  bob: { sub: 'sub-bob', preferred_username: 'bob', name: 'Bob', email: 'bob@example.test', email_verified: true, organization: ['globex'] },
  boss: { sub: 'sub-boss', preferred_username: 'boss', name: 'Globex Admin', email: 'boss@example.test', email_verified: true, organization: ['globex'] },
};

/** Mock provider. `next` sets who signs in and, optionally, how to corrupt the ID token. */
export async function mockProvider() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const forged = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const codes = new Map();
  const state = { next: { person: PEOPLE.alice }, requests: [], offset: 0 };
  let issuer;
  const reply = (res, status, value) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(value));
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, issuer);
    if (url.pathname.endsWith('/.well-known/openid-configuration')) {
      return reply(res, 200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/certs`,
        end_session_endpoint: `${issuer}/logout`,
      });
    }
    if (url.pathname.endsWith('/certs')) {
      return reply(res, 200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig' }] });
    }
    if (url.pathname.endsWith('/authorize')) {
      const query = Object.fromEntries(url.searchParams);
      state.requests.push(query);
      const code = randomUUID();
      codes.set(code, { ...query, ...state.next });
      const back = new URL(query.redirect_uri);
      back.search = new URLSearchParams({ code, state: query.state });
      res.writeHead(302, { Location: back.href });
      return res.end();
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const form = new URLSearchParams(body);
    const grant = codes.get(form.get('code'));
    codes.delete(form.get('code'));
    const basic = `Basic ${Buffer.from('zoo-remote:test-secret').toString('base64')}`;
    const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    if (!grant || req.headers.authorization !== basic || challenge !== grant.code_challenge ||
        form.get('redirect_uri') !== grant.redirect_uri) {
      return reply(res, 400, { error: 'invalid_grant' });
    }
    const now = Math.floor((Date.now() + state.offset) / 1000);
    const claims = { iss: issuer, aud: 'zoo-remote', azp: 'zoo-remote', iat: now, exp: now + 300, nonce: grant.nonce, ...grant.person, ...grant.claims };
    const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const signed = `${part({ alg: grant.alg ?? 'RS256', kid: 'k1' })}.${part(claims)}`;
    const signature = sign('sha256', Buffer.from(signed), grant.forge ? forged : privateKey).toString('base64url');
    reply(res, 200, { id_token: `${signed}.${signature}`, access_token: 'unused', token_type: 'Bearer' });
  });
  issuer = `http://127.0.0.1:${await listen(server)}/realms/zoo`;
  return { issuer, state, close: () => { server.closeAllConnections(); server.close(); } };
}

/** Minimal cookie-keeping browser. */
export class Browser {
  cookies = new Map();
  constructor(base) { this.base = base; }

  async fetch(path, { form, headers = {} } = {}) {
    const url = new URL(path, this.base);
    const ours = url.origin === this.base;
    const response = await fetch(url, {
      method: form ? 'POST' : 'GET',
      redirect: 'manual',
      body: form ? new URLSearchParams(form) : undefined,
      headers: {
        ...(ours && this.cookies.size ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
        ...headers,
      },
    });
    if (ours) {
      for (const line of response.headers.getSetCookie()) {
        const [name, value] = line.split(';')[0].split('=');
        if (value) this.cookies.set(name, value);
        else this.cookies.delete(name);
      }
    }
    return { status: response.status, headers: response.headers, location: response.headers.get('location'), body: await response.text() };
  }

  /** Follows our redirect to the provider and its redirect back. */
  async through(path) {
    const first = await this.fetch(path);
    if (first.status !== 303) return first;
    const provider = await this.fetch(first.location);
    return this.fetch(provider.location);
  }

  async csrf(path) {
    return /name="csrf" value="([^"]+)"/.exec((await this.fetch(path)).body)?.[1];
  }
}

export async function setup(env = {}) {
  const provider = await mockProvider();
  let offset = 0;
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const config = loadConfig({
    PUBLIC_URL: base,
    OIDC_ISSUER: provider.issuer,
    OIDC_CLIENT_SECRET: 'test-secret',
    ADMIN_EMAILS: 'admin@example.test, BOSS@example.test',
    DB_PATH: ':memory:',
    PORT: String(port),
    ...env,
  });
  const app = createApp(config, { now: () => Date.now() + offset });
  app.server.listen(port, '127.0.0.1');
  await once(app.server, 'listening');

  async function call(method, path, { body, token, raw, headers = {} } = {}) {
    const response = await fetch(base + path, {
      method,
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    return { status: response.status, text, data, headers: response.headers };
  }

  const startDevice = async (device) => (await call('POST', '/api/oidc/auth', {
    body: { op: 'zoo', id: device.id, uuid: device.uuid, deviceInfo: { os: 'linux', type: 'client', name: device.name ?? 'pc' }, apiDomain: base },
  })).data;

  const query = async (flow, device) => (await call('GET',
    `/api/oidc/auth-query?${new URLSearchParams({ code: flow.code, id: device.id, uuid: device.uuid })}`)).data;

  /** Whole app sign-in, confirmation included. */
  async function signInDevice(person, device, { decision = 'approve', org } = {}) {
    provider.state.next = { person };
    const flow = await startDevice(device);
    const browser = new Browser(base);
    const page = await browser.through(flow.url);
    const csrf = /name="csrf" value="([^"]+)"/.exec(page.body)?.[1];
    if (!csrf) return { page, result: await query(flow, device) };
    const confirmed = await browser.fetch('/auth/confirm', {
      form: { csrf, decision, org: org ?? unescape(/<option value="([^"]+)"/.exec(page.body)[1]) },
    });
    const result = await query(flow, device);
    return { page, confirmed, result, token: result.access_token };
  }

  async function signInPortal(person, org) {
    provider.state.next = { person };
    const browser = new Browser(base);
    let page = await browser.through('/auth/login');
    if (page.status === 200) {
      const csrf = /name="csrf" value="([^"]+)"/.exec(page.body)[1];
      page = await browser.fetch('/auth/org', { form: { csrf, org } });
    }
    if (page.status !== 303) throw new Error(`portal sign-in failed: ${page.status}`);
    return browser;
  }

  return {
    base, app, provider, call, startDevice, query, signInDevice, signInPortal,
    advance: (ms) => { offset += ms; provider.state.offset = offset; },
    async close() { await app.close(); provider.close(); },
  };
}

export const device = (id, uuid = Buffer.from(`uuid-${id}`).toString('base64'), name) => ({ id, uuid, name });
