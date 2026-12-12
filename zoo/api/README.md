# Zoo Remote API and portal

API server and web portal for the Zoo Remote client. Node 24+, no npm dependencies, SQLite storage.

## Zoo IAM client

- Client ID `zoo-remote`, confidential (client secret), standard flow only.
- Valid redirect URI: `<PUBLIC_URL>/auth/callback`
- Valid post logout redirect URI: `<PUBLIC_URL>/`
- PKCE method: S256.
- Scopes: `openid email profile organization:*`. The ID token must contain `email`, `email_verified`
  and `organization` (turn on "Add to ID token" on the organization mapper).

## Deploy

1. `cp .env.example .env`, set `PUBLIC_URL`, `OIDC_CLIENT_SECRET`, `ADMIN_EMAILS`.
2. `docker compose up -d --build`
3. Proxy `PUBLIC_URL` (TLS) to `127.0.0.1:8300`. The proxy must set `X-Forwarded-For`, and should
   not log query strings (sign-in codes pass through them).
4. Check `<PUBLIC_URL>/healthz` returns `ok`.

Data is in the volume `zoo-remote-api-data` (SQLite). Back it up before upgrades. It holds personal
data: names, emails, device details, session and file-transfer history.

## App build

The client needs `api-server=<PUBLIC_URL>`.

## Rules

- A device (Device ID + uuid) is bound to the organization chosen on the browser confirmation page.
  Another organization, or another machine using the same ID, is refused until an administrator of
  the owning organization revokes it.
- Members see their own devices and sessions. Emails listed in `ADMIN_EMAILS` are administrators of
  whichever organization they are signed in to.
- App tokens are stored hashed. Revocation and logout apply on the next request.
- A user removed in Zoo IAM is noticed at their next sign-in. Until then their tokens live up to
  `TOKEN_MAX_DAYS`, so also use "Revoke all sessions" on the Users page.

## Development

`node --test test/*.test.js` runs the tests against a mock OIDC provider.
`PUBLIC_URL` and `OIDC_ISSUER` may use `http` for localhost only.

## Not implemented

Unattended access, connection tickets, shared address books, device strategies, recording upload
(`/api/record`), command-line deploy (`/api/devices/cli`, `/api/devices/deploy`) and
`/api/switch-grant`.
