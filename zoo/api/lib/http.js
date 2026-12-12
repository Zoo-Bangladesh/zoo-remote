export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function send(res, status, body = '', type = 'text/plain; charset=utf-8', headers = {}) {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

export const json = (res, status, value) =>
  send(res, status, JSON.stringify(value), 'application/json; charset=utf-8');

export function redirect(res, location, headers = {}) {
  send(res, 303, '', 'text/plain', { Location: location, ...headers });
}

export async function readBody(req, limit) {
  // Replying while the client is still sending resets the connection, and the client never sees the
  // 413. So discard the excess first, but only up to a few times the limit.
  const drainTo = limit * 4;
  const tooLarge = () => new HttpError(413, 'Request body too large');
  if (Number(req.headers['content-length']) > drainTo) throw tooLarge();
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > drainTo) throw tooLarge();
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) throw tooLarge();
  return Buffer.concat(chunks).toString('utf8');
}

export async function readJson(req, limit) {
  // The client's session_id is a u64, which JSON.parse would round. Keep its digits as a string.
  // An escaped quote inside a string value cannot match this pattern.
  const raw = (await readBody(req, limit)).replace(/"session_id"\s*:\s*(\d+)/g, '"session_id":"$1"');
  let value;
  try {
    value = JSON.parse(raw || '{}');
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Expected a JSON object');
  }
  return value;
}

export function parseCookies(req) {
  const cookies = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) cookies[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return cookies;
}

export function cookie(config, name, value, maxAgeSeconds) {
  const secure = config.publicUrl.startsWith('https:') ? '; Secure' : '';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function clientIp(config, req) {
  if (config.trustProxy) {
    // The right-most entry is the one appended by our own reverse proxy.
    const last = req.headers['x-forwarded-for']?.split(',').at(-1)?.trim();
    if (last) return last;
  }
  return req.socket.remoteAddress ?? '';
}

export function rateLimiter(now) {
  const windows = new Map();
  return function allow(key, [max, windowMs]) {
    const time = now();
    let entry = windows.get(key);
    if (!entry || entry.reset <= time) {
      if (windows.size >= 50_000) {
        for (const [k, v] of windows) if (v.reset <= time) windows.delete(k);
        if (windows.size >= 50_000) return false;
      }
      windows.set(key, (entry = { count: 0, reset: time + windowMs }));
    }
    return ++entry.count <= max;
  };
}
