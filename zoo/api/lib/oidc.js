import { createHash, createPublicKey, constants, verify } from 'node:crypto';
import { randomToken, safeEqual } from './util.js';

const ALGORITHMS = {
  RS256: { kty: 'RSA' },
  PS256: { kty: 'RSA', options: { padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 } },
  ES256: { kty: 'EC', options: { dsaEncoding: 'ieee-p1363' } },
};

export function oidcClient(config, now) {
  let discovery;
  let discoveryAt = 0;
  let keys = [];
  let keysAt = 0;
  const redirectUri = `${config.publicUrl}/auth/callback`;

  async function fetchJson(url, init) {
    const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`IAM request failed with status ${response.status}`);
    return response.json();
  }

  async function metadata() {
    if (!discovery || now() - discoveryAt > 3600_000) {
      const found = await fetchJson(`${config.issuer}/.well-known/openid-configuration`);
      if (found.issuer?.replace(/\/+$/, '') !== config.issuer) throw new Error('IAM issuer mismatch');
      discovery = found;
      discoveryAt = now();
    }
    return discovery;
  }

  async function signingKey(header) {
    const find = () => keys.find((k) =>
      k.kid === header.kid && k.kty === ALGORITHMS[header.alg].kty && k.use !== 'enc');
    // Unknown key ids trigger a refetch (key rotation), at most every 10 seconds.
    if (!find() && now() - keysAt > 10_000) {
      keys = (await fetchJson((await metadata()).jwks_uri)).keys ?? [];
      keysAt = now();
    }
    const jwk = find();
    if (!jwk) throw new Error('Unknown ID token signing key');
    return createPublicKey({ key: jwk, format: 'jwk' });
  }

  async function verifyIdToken(idToken, nonce) {
    const parts = String(idToken).split('.');
    if (parts.length !== 3) throw new Error('Malformed ID token');
    const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    const header = decode(parts[0]);
    if (!Object.hasOwn(ALGORITHMS, header.alg)) throw new Error('Unsupported ID token algorithm');
    const key = await signingKey(header);
    const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
    const valid = verify('sha256', signed, { key, ...ALGORITHMS[header.alg].options },
      Buffer.from(parts[2], 'base64url'));
    if (!valid) throw new Error('Bad ID token signature');

    const claims = decode(parts[1]);
    const seconds = now() / 1000;
    const audience = [claims.aud].flat();
    if (claims.iss?.replace(/\/+$/, '') !== config.issuer) throw new Error('Wrong ID token issuer');
    if (!audience.includes(config.clientId)) throw new Error('Wrong ID token audience');
    if ((audience.length > 1 || claims.azp !== undefined) && claims.azp !== config.clientId) {
      throw new Error('Wrong ID token authorized party');
    }
    if (typeof claims.exp !== 'number' || claims.exp < seconds - 30) throw new Error('ID token expired');
    if (typeof claims.iat === 'number' && claims.iat > seconds + 300) throw new Error('ID token from the future');
    if (!safeEqual(claims.nonce, nonce)) throw new Error('Wrong ID token nonce');
    if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('ID token has no subject');
    return claims;
  }

  return {
    redirectUri,

    async authorizationRequest() {
      const state = randomToken();
      const nonce = randomToken();
      const verifier = randomToken();
      const url = new URL((await metadata()).authorization_endpoint);
      url.search = new URLSearchParams({
        response_type: 'code',
        client_id: config.clientId,
        redirect_uri: redirectUri,
        scope: 'openid email profile organization:*',
        state,
        nonce,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      }).toString();
      return { url: url.href, state, nonce, verifier };
    },

    async exchange(code, verifier, nonce) {
      const basic = [config.clientId, config.clientSecret].map(encodeURIComponent).join(':');
      const tokens = await fetchJson((await metadata()).token_endpoint, {
        method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(basic).toString('base64')}` },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }),
      });
      return verifyIdToken(tokens.id_token, nonce);
    },

    async endSessionUrl() {
      const endpoint = (await metadata()).end_session_endpoint;
      if (!endpoint) return null;
      const url = new URL(endpoint);
      url.searchParams.set('client_id', config.clientId);
      url.searchParams.set('post_logout_redirect_uri', `${config.publicUrl}/`);
      return url.href;
    },
  };
}
