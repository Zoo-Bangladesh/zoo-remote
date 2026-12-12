const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function secureUrl(name, value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute URL`);
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname))) {
    throw new Error(`${name} must use https (http is allowed for localhost only)`);
  }
  return value.replace(/\/+$/, '');
}

const list = (value) => (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);

function positive(env, name, fallback) {
  const value = env[name] ? Number(env[name]) : fallback;
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
  return value;
}

export function loadConfig(env) {
  for (const name of ['PUBLIC_URL', 'OIDC_CLIENT_SECRET']) {
    if (!env[name]) throw new Error(`${name} is required`);
  }
  const publicUrl = secureUrl('PUBLIC_URL', env.PUBLIC_URL);
  if (new URL(publicUrl).pathname !== '/') throw new Error('PUBLIC_URL must not contain a path');
  return {
    publicUrl,
    issuer: secureUrl('OIDC_ISSUER', env.OIDC_ISSUER || 'https://iam.zooever.com/realms/zoo'),
    clientId: env.OIDC_CLIENT_ID || 'zoo-remote',
    clientSecret: env.OIDC_CLIENT_SECRET,
    adminEmails: new Set(list(env.ADMIN_EMAILS).map((s) => s.toLowerCase())),
    allowedOrgs: new Set(list(env.ALLOWED_ORGS)),
    host: env.HOST || '127.0.0.1',
    port: env.PORT === '0' ? 0 : positive(env, 'PORT', 8300),
    dbPath: env.DB_PATH || './zoo-remote.db',
    trustProxy: env.TRUST_PROXY === '1',
    supportUrl: env.SUPPORT_URL ? secureUrl('SUPPORT_URL', env.SUPPORT_URL) : '',
    supportText: env.SUPPORT_TEXT || 'Contact your organization\'s IT administrator.',
    tokenTtlMs: positive(env, 'TOKEN_TTL_DAYS', 7) * 86400_000,
    tokenMaxMs: positive(env, 'TOKEN_MAX_DAYS', 30) * 86400_000,
    webIdleMs: positive(env, 'WEB_IDLE_HOURS', 12) * 3600_000,
    webMaxMs: positive(env, 'WEB_MAX_HOURS', 72) * 3600_000,
    flowTtlMs: 5 * 60_000,
    onlineMs: positive(env, 'ONLINE_SECONDS', 45) * 1000,
    maxBody: 64 * 1024,
    maxAbBody: 1024 * 1024,
    maxFlows: positive(env, 'MAX_PENDING_SIGNINS', 2000),
    maxUnenrolled: positive(env, 'MAX_UNENROLLED', 1000),
    limits: {
      // [requests, window in ms]
      signinPerIp: [positive(env, 'RATE_SIGNIN_PER_MIN', 30), 60_000],
      pollPerIp: [positive(env, 'RATE_POLL_PER_MIN', 900), 60_000],
      devicePerIp: [positive(env, 'RATE_DEVICE_PER_IP_PER_MIN', 3000), 60_000],
      devicePerId: [positive(env, 'RATE_DEVICE_PER_ID_PER_MIN', 240), 60_000],
      newUnenrolledPerIp: [positive(env, 'RATE_NEW_UNENROLLED_PER_HOUR', 50), 3600_000],
      notePerIp: [30, 60_000],
    },
  };
}
