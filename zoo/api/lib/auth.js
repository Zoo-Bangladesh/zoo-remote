// OIDC sign-in, for both the app (start, browser confirmation, poll) and the portal.
import { HttpError, json, readJson, readBody, redirect, parseCookies, cookie, clientIp } from './http.js';
import { layout, pages } from './views.js';
import { randomToken, sha256, safeEqual, text, validDeviceId, validUuid } from './util.js';

const PENDING = 'No authed oidc is found';
const FLOW_COOKIE = 'zr_flow';

export function auth({ config, db, now, allow, accounts, oidc, sendPage }) {
  const flows = new Map();
  const ttlSeconds = config.flowTtlMs / 1000;

  function prune() {
    for (const [id, flow] of flows) if (flow.expires <= now()) flows.delete(id);
  }

  function newFlow(fields) {
    prune();
    if (flows.size >= config.maxFlows) throw new HttpError(429, 'Too many pending sign-ins, try again later');
    const id = randomToken();
    const flow = { id, status: 'new', expires: now() + config.flowTtlMs, ...fields };
    flows.set(id, flow);
    return flow;
  }

  const findFlow = (predicate) => {
    prune();
    for (const flow of flows.values()) if (predicate(flow)) return flow;
    return null;
  };

  const limitSignIn = (req) => {
    if (!allow(`signin:${clientIp(config, req)}`, config.limits.signinPerIp)) {
      throw new HttpError(429, 'Too many sign-in attempts, try again in a minute');
    }
  };

  const message = (res, status, title, body, headers) =>
    sendPage(res, status, layout(title, null, pages.message(body)), headers);

  async function toProvider(res, flow) {
    const request = await oidc.authorizationRequest();
    const binding = randomToken();
    Object.assign(flow, {
      state: request.state, nonce: request.nonce, verifier: request.verifier, browser: sha256(binding),
    });
    redirect(res, request.url, { 'Set-Cookie': cookie(config, FLOW_COOKIE, binding, ttlSeconds) });
  }

  const sameBrowser = (req, flow) => {
    const value = parseCookies(req)[FLOW_COOKIE];
    return !!value && safeEqual(sha256(value), flow.browser);
  };

  function signInToPortal(res, flow, org) {
    flows.delete(flow.id);
    const token = accounts.createWebSession(flow.identity.sub, org);
    redirect(res, '/', {
      'Set-Cookie': [
        cookie(config, 'zr_session', token, config.webMaxMs / 1000),
        cookie(config, FLOW_COOKIE, '', 0),
      ],
    });
  }

  /** Form posted from a sign-in page: same origin, same browser, matching CSRF token. */
  async function flowForm(req, status) {
    const origin = req.headers.origin;
    if (origin && origin !== new URL(config.publicUrl).origin) throw new HttpError(403, 'Cross-site request refused');
    const form = new URLSearchParams(await readBody(req, config.maxBody));
    const flow = findFlow((f) => f.status === status && safeEqual(f.csrf, form.get('csrf')));
    if (!flow || !sameBrowser(req, flow)) throw new HttpError(403, 'This sign-in page has expired. Start again.');
    return { form, flow };
  }

  return {
    /** Forget sign-ins a user has approved but not collected yet. */
    cancelFor(sub, org) {
      for (const [id, flow] of flows) {
        if (flow.identity?.sub === sub && (!org || flow.org === org)) flows.delete(id);
      }
    },

    async start(req, res) {
      limitSignIn(req);
      const body = await readJson(req, config.maxBody);
      if (!validDeviceId(body.id) || !validUuid(body.uuid)) throw new HttpError(400, 'Invalid device identity');
      if (body.op !== 'zoo') throw new HttpError(400, 'Unknown sign-in provider');
      const code = randomToken();
      const flow = newFlow({
        kind: 'device',
        pollHash: sha256(code),
        rid: body.id,
        uuid: body.uuid,
        device: { name: text(body.deviceInfo?.name, 100), os: text(body.deviceInfo?.os, 50) },
      });
      // The browser link and the polling secret differ, so holding one does not give the other.
      json(res, 200, { code, url: `${config.publicUrl}/auth/device?flow=${flow.id}` });
    },

    /** The app treats PENDING as "keep polling" and any other error as final. */
    query(req, res, url) {
      if (!allow(`poll:${clientIp(config, req)}`, config.limits.pollPerIp)) return json(res, 200, { error: PENDING });
      const code = url.searchParams.get('code') ?? '';
      const hash = sha256(code);
      const flow = findFlow((f) => f.pollHash === hash);
      if (!flow) return json(res, 200, { error: 'Sign-in expired. Please start again.' });
      if (flow.rid !== url.searchParams.get('id') || flow.uuid !== url.searchParams.get('uuid')) {
        return json(res, 200, { error: 'This sign-in belongs to another device.' });
      }
      if (flow.status === 'failed') {
        flows.delete(flow.id);
        return json(res, 200, { error: flow.error });
      }
      if (flow.status !== 'approved') return json(res, 200, { error: PENDING });
      flows.delete(flow.id);
      const { sub } = flow.identity;
      const device = db.get(`SELECT id FROM devices WHERE rid = ? AND uuid = ? AND org = ? AND owner_sub = ?
        AND status = 'active'`, flow.rid, flow.uuid, flow.org, sub);
      if (!device) return json(res, 200, { error: 'This device registration was revoked.' });
      const token = accounts.issueToken(sub, flow.org, device.id);
      const user = accounts.tokenUser(token);
      json(res, 200, {
        access_token: token,
        type: 'access_token',
        tfa_type: '',
        secret: '',
        user: {
          name: user.username, display_name: user.name, avatar: '', email: user.email, note: '',
          status: 1, info: {}, is_admin: user.admin,
        },
      });
    },

    async deviceLink(req, res, url) {
      limitSignIn(req);
      const flow = flows.get(url.searchParams.get('flow') ?? '');
      if (!flow || flow.kind !== 'device' || flow.status !== 'new' || flow.expires <= now()) {
        return message(res, 400, 'Sign-in link expired', 'Start sign-in again from the Zoo Remote app.');
      }
      await toProvider(res, flow);
    },

    async portalLogin(req, res) {
      limitSignIn(req);
      await toProvider(res, newFlow({ kind: 'portal' }));
    },

    async callback(req, res, url) {
      limitSignIn(req);
      const state = url.searchParams.get('state');
      const flow = state ? findFlow((f) => f.status === 'new' && f.state === state) : null;
      if (!flow || !sameBrowser(req, flow)) {
        return message(res, 400, 'Sign-in expired', 'Start sign-in again in this browser.');
      }
      flow.state = undefined;
      const fail = (title, reason) => {
        if (flow.kind === 'device') Object.assign(flow, { status: 'failed', error: reason });
        else flows.delete(flow.id);
        message(res, 403, title, reason);
      };
      const code = url.searchParams.get('code');
      if (!code) return fail('Sign-in failed', 'Zoo IAM did not complete the sign-in.');
      let claims;
      try {
        claims = await oidc.exchange(code, flow.verifier, flow.nonce);
      } catch (error) {
        console.error(`OIDC sign-in failed: ${error.message}`);
        return fail('Sign-in failed', 'The response from Zoo IAM could not be verified.');
      }
      let identity;
      try {
        identity = accounts.identityFromClaims(claims);
      } catch (error) {
        return fail('Access refused', error.message);
      }
      accounts.saveIdentity(identity);
      Object.assign(flow, { identity, csrf: randomToken() });
      if (flow.kind === 'device') {
        flow.status = 'confirm';
        return sendPage(res, 200, layout('Confirm this device', null, pages.confirmDevice(flow)));
      }
      if (identity.orgs.length === 1) return signInToPortal(res, flow, identity.orgs[0]);
      flow.status = 'choose';
      sendPage(res, 200, layout('Choose organization', null, pages.chooseOrg(flow)));
    },

    async chooseOrg(req, res) {
      const { form, flow } = await flowForm(req, 'choose');
      const org = form.get('org');
      if (!flow.identity.orgs.includes(org)) throw new HttpError(403, 'Not a member of that organization');
      signInToPortal(res, flow, org);
    },

    async confirm(req, res) {
      const { form, flow } = await flowForm(req, 'confirm');
      const clear = { 'Set-Cookie': cookie(config, FLOW_COOKIE, '', 0) };
      if (form.get('decision') !== 'approve') {
        Object.assign(flow, { status: 'failed', error: 'Sign-in was cancelled in the browser.' });
        return message(res, 200, 'Sign-in cancelled', 'The device was not signed in.', clear);
      }
      const org = form.get('org');
      if (!flow.identity.orgs.includes(org)) throw new HttpError(403, 'Not a member of that organization');
      const refusal = accounts.enroll(
        { rid: flow.rid, uuid: flow.uuid, deviceName: flow.device.name, deviceOs: flow.device.os },
        flow.identity.sub, org);
      if (refusal) {
        Object.assign(flow, { status: 'failed', error: refusal });
        return message(res, 409, 'Device not registered', refusal, clear);
      }
      Object.assign(flow, { status: 'approved', org });
      message(res, 200, 'Device signed in', 'You can close this window and return to Zoo Remote.', clear);
    },
  };
}
