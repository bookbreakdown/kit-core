import { validateAuthConfig } from './config';
import { ApiError, messageOf } from './errors';
import { parseAuthResult, parseLoose, parseMessage, parsePasswordSetupBegin, parsePurgeAfter, parseUser } from './parse';
import type { GuardedSession } from './session';
import type { TrustedDevice } from './trustedDevice';
import type { AuthConfig, AuthLabels, AuthResult, AuthUser, PasswordSetupBegin } from './types';

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  parse: (json: unknown, path: string) => T;
  /** required: a missing session is an error before the call; optional: sent when present; none: never sent. */
  auth?: 'optional' | 'required' | 'none';
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export type UnauthorizedListener = (event: { type: 'unauthorized'; path: string; token: string; generation: number }) => void;

export interface AuthClientDeps {
  config: AuthConfig;
  session: GuardedSession;
  trustedDevice?: TrustedDevice;
  /** Extra headers the host always sends (X-App-Platform, X-App-Version, X-Billing-Customer …). */
  headers?: () => Promise<Record<string, string>> | Record<string, string>;
  fetch?: typeof fetch;
}

export interface BonusAuthInput { bonus_context: string; marketing_opt_in?: boolean; marketing_notice_version?: string; idempotency_key?: string }

export type AuthClient = ReturnType<typeof createAuthClient>;

/** The account API client: one request function (headers, session, the server's words on failure) and the auth endpoints. */
export function createAuthClient(deps: AuthClientDeps) {
  const config = validateAuthConfig(deps.config);
  const labels: AuthLabels = config.labels;
  const { session, trustedDevice } = deps;
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const listeners = new Set<UnauthorizedListener>();

  async function baseHeaders(): Promise<Record<string, string>> {
    const remembered = trustedDevice ? await trustedDevice.get() : null;
    return {
      ...(deps.headers ? await deps.headers() : {}),
      ...(remembered ? { 'X-Trusted-Device': remembered } : {}),
      Accept: 'application/json',
      'X-App': config.app,
    };
  }

  async function request<T>(path: string, opts: RequestOptions<T>): Promise<T> {
    const { method = 'GET', body, parse, auth = 'optional', headers = {}, signal } = opts;
    const token = auth === 'none' ? null : await session.get();
    const generation = session.generation();
    if (auth === 'required' && !token) throw new ApiError(401, labels.signInToContinue, path);
    const h: Record<string, string> = { ...(await baseHeaders()), ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = `Bearer ${token}`;
    const res = await doFetch(`${config.apiBase}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal });
    const text = await res.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (res.status === 401 && token && auth !== 'none' && await session.get() === token && session.generation() === generation) {
      for (const l of listeners) l({ type: 'unauthorized', path, token, generation });
    }
    if (!res.ok) throw new ApiError(res.status, messageOf(json, res.status), path, json);
    return parse(json, path);
  }

  const asChallenge = (token: string) => ({ auth: 'none' as const, headers: { Authorization: `Bearer ${token}` } });
  /** With a token: the sign-in challenge authenticates the one call. Without: the stored session does. */
  const tf = (path: string, token: string | undefined, method: 'GET' | 'POST', body?: unknown) =>
    request(`/api/2fa/${path}`, { method, body, parse: parseLoose, ...(token ? asChallenge(token) : { auth: 'required' as const }) });

  const auth = {
    login: (email: string, password: string, deviceName: string | undefined, bonus?: BonusAuthInput): Promise<AuthResult> =>
      request('/api/login', { auth: 'none', method: 'POST', body: { email, password, device_name: deviceName, ...bonus }, parse: parseAuthResult }),
    register: (name: string, email: string, password: string, deviceName: string | undefined, bonus?: BonusAuthInput): Promise<AuthResult> =>
      request('/api/register', { auth: 'none', method: 'POST', body: { name, email, password, password_confirmation: password, device_name: deviceName, ...bonus }, parse: parseAuthResult }),
    totpVerify: (challengeToken: string, code: string, deviceName: string | undefined): Promise<AuthResult> =>
      request('/api/totp/verify', { ...asChallenge(challengeToken), method: 'POST', body: { code, device_name: deviceName }, parse: parseAuthResult }),
    magicLinkSend: (email: string) => request('/api/magic-link', { auth: 'none', method: 'POST', body: { email }, parse: parseMessage }),
    magicLinkVerify: (token: string, deviceName: string): Promise<AuthResult> =>
      request(`/auth/magic-link/${encodeURIComponent(token)}?device_name=${encodeURIComponent(deviceName)}`, { auth: 'none', parse: parseAuthResult }),
    passwordSetupRequest: (email: string) => request('/api/password-setup/request', { auth: 'none', method: 'POST', body: { email }, parse: parseMessage }),
    passwordSetupVerify: (email: string, token: string): Promise<PasswordSetupBegin> =>
      request('/api/password-setup/verify', { auth: 'none', method: 'POST', body: { email, token }, parse: parsePasswordSetupBegin }),
    passwordSetupComplete: (body: { email: string; token: string; password: string; totp_code: string; totp_secret?: string; device_name: string }): Promise<AuthResult> =>
      request('/api/password-setup/complete', { auth: 'none', method: 'POST', body: { ...body, password_confirmation: body.password }, parse: parseAuthResult }),
    restore: (token: string, deviceName: string): Promise<AuthResult> =>
      request('/api/user/restore', { auth: 'none', method: 'POST', body: { token, device_name: deviceName }, parse: parseAuthResult }),
    googleToken: (idToken: string, deviceName: string): Promise<AuthResult> =>
      request('/api/auth/google/token', { auth: 'none', method: 'POST', body: { id_token: idToken, device_name: deviceName }, parse: parseAuthResult }),
    /** Sign in with Apple: the identity token from iOS or the Apple JS SDK, plus the name Apple sends only the first time. */
    appleToken: (identityToken: string, name: string | null | undefined, deviceName: string): Promise<AuthResult> =>
      request('/api/auth/apple/token', { auth: 'none', method: 'POST', body: { identity_token: identityToken, name: name || undefined, device_name: deviceName }, parse: parseAuthResult }),
    user: <U = AuthUser>(parse: (json: unknown, path: string) => U = parseUser as unknown as (json: unknown, path: string) => U): Promise<U> =>
      request('/api/user', { auth: 'required', parse: (json, path) => parse(json && typeof json === 'object' && 'data' in (json as object) ? (json as { data: unknown }).data : json, path) }),
    logout: () => request('/api/logout', { auth: 'required', method: 'POST', parse: parseMessage }),
  };

  /** The second step. Pass the challenge token while signing in; pass nothing from Account (the session signs the call). */
  const twoFactor = {
    status: (token?: string) => tf('status', token, 'GET') as Promise<{ failures_hint?: boolean; default_method?: string | null }>,
    verify: (token: string, body: { method: string; code: string; remember_device?: boolean; device_name?: string }): Promise<AuthResult> =>
      request('/api/2fa/verify', { ...asChallenge(token), method: 'POST', body: { remember_device: config.twoFactor.rememberDevice, ...body }, parse: parseAuthResult }),
    emailSend: (token?: string) => tf('email/send', token, 'POST', {}),
    emailConfirm: (code: string) => tf('email/confirm', undefined, 'POST', { code }),
    totpBegin: () => tf('enroll/totp', undefined, 'POST', {}) as Promise<{ secret: string; qr_svg: string }>,
    totpConfirm: (code: string) => tf('enroll/totp/confirm', undefined, 'POST', { code }) as Promise<{ recovery_codes?: string[] }>,
    useEmail: (method: string, code: string) => tf('use-email', undefined, 'POST', { method, code }),
    disable: (method: string, code: string) => tf('disable', undefined, 'POST', { method, code }),
    recoveryCodes: (method: string, code: string) => tf('recovery-codes', undefined, 'POST', { method, code }) as Promise<{ recovery_codes?: string[] }>,
    signOutEverywhere: () => tf('sign-out-everywhere', undefined, 'POST', {}),
  };

  /** The signed-in account: a password set-up email, and deletion (30-day window; 403 = sign in again, the server decides). */
  const account = {
    requestPasswordSetup: () => request('/api/password-setup/request-authenticated', { auth: 'required', method: 'POST', body: {}, parse: parseMessage }),
    deleteAccount: (password: string | null) => request('/api/user', { auth: 'required', method: 'DELETE', body: password ? { password } : {}, parse: parsePurgeAfter }),
  };

  return {
    account,
    config,
    labels,
    session,
    trustedDevice,
    request,
    /** The auth provider subscribes: a 401 on an authenticated call ends the session quietly. */
    onUnauthorized(l: UnauthorizedListener): () => void { listeners.add(l); return () => { listeners.delete(l); }; },
    auth,
    twoFactor,
  };
}
