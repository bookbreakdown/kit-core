import { SchemaError } from './errors';
import type { AuthResult, AuthUser, Challenge, PasswordSetupBegin, TwoFactorMethod } from './types';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (o: Obj, k: string, path: string): string => { const v = o[k]; if (typeof v !== 'string') throw new SchemaError(path, `${k} expected string`); return v; };
const optStr = (o: Obj, k: string): string | null => (typeof o[k] === 'string' ? (o[k] as string) : null);

export function parseUser(json: unknown, path: string): AuthUser {
  if (!isObj(json)) throw new SchemaError(path, 'user expected object');
  if (typeof json.id !== 'number') throw new SchemaError(path, 'user.id expected number');
  return { ...json, id: json.id, name: str(json, 'name', path), email: str(json, 'email', path) };
}

function parseMethods(v: unknown, path: string): TwoFactorMethod[] {
  if (!Array.isArray(v)) throw new SchemaError(path, 'methods expected array');
  return v.map((m) => { if (!isObj(m)) throw new SchemaError(path, 'method expected object'); return { key: str(m, 'key', path), label: str(m, 'label', path) }; });
}

/** login / register / totp verify / 2fa verify / restore / magic link / Google: a session, a challenge, or a deleted account. */
export function parseAuthResult(json: unknown, path: string): AuthResult {
  if (!isObj(json)) throw new SchemaError(path, '(root) expected object');
  if (json.totp_required === true) {
    const challenge: Challenge = {
      defaultMethod: str(json, 'default_method', path),
      methods: parseMethods(json.methods, path),
      emailHint: optStr(json, 'email_hint'),
      emailSent: json.email_sent === true,
    };
    return { kind: 'challenge', challengeToken: str(json, 'challenge_token', path), challenge };
  }
  if (json.account_deleted === true) return { kind: 'deleted', purgeAfter: str(json, 'purge_after', path), restoreToken: str(json, 'restore_token', path) };
  if (typeof json.token === 'string') return { kind: 'session', token: json.token, trustedDevice: optStr(json, 'trusted_device'), user: parseUser(json.user, path), raw: json };
  throw new SchemaError(path, 'no token, challenge or deleted account');
}

/** `{ message }`, or `{ data: { message } }` (the CTE server wraps some answers, e.g. POST /api/magic-link). */
export function parseMessage(json: unknown, path: string): { message: string } {
  if (!isObj(json)) throw new SchemaError(path, '(root) expected object');
  const o = typeof json.message !== 'string' && isObj(json.data) ? json.data : json;
  return { message: str(o, 'message', path) };
}

export function parsePasswordSetupBegin(json: unknown, path: string): PasswordSetupBegin {
  if (!isObj(json) || json.valid !== true) throw new SchemaError(path, 'valid expected true');
  if (typeof json.has_password !== 'boolean' || typeof json.totp_enrolled !== 'boolean') throw new SchemaError(path, 'has_password/totp_enrolled expected boolean');
  return { valid: true, hasPassword: json.has_password, totpEnrolled: json.totp_enrolled, totpSecret: optStr(json, 'totp_secret'), totpQrUrl: optStr(json, 'totp_qr_url') };
}

export const parseLoose = (json: unknown, path: string): Obj => { if (!isObj(json)) throw new SchemaError(path, '(root) expected object'); return json; };

/** DELETE /api/user: `{ data: { purge_after } }` (the date the account is erased; null when the server erased it at once). */
export function parsePurgeAfter(json: unknown, path: string): { purgeAfter: string | null } {
  const d = isObj(json) && isObj(json.data) ? json.data : json;
  if (!isObj(d) || !('purge_after' in d)) throw new SchemaError(path, 'purge_after expected');
  return { purgeAfter: optStr(d, 'purge_after') };
}
