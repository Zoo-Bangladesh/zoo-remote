import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export function safeEqual(a, b) {
  return typeof a === 'string' && typeof b === 'string' &&
    timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}

/** Untrusted value to a bounded single-line string. */
export function text(value, max = 200) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ').slice(0, max);
}

export const int = (value) => (Number.isSafeInteger(value) ? value : null);

export const validDeviceId = (v) => typeof v === 'string' && /^[\w.\-]{1,64}$/.test(v);
export const validUuid = (v) => typeof v === 'string' && /^[A-Za-z0-9+/=_-]{1,512}$/.test(v);
