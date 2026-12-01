import { createAuthClient, createTrustedDevice, guardedSession, REGISTER_REFUSED, type AuthConfig, type KvLike } from '..';

/** A recorded call to the mocked account API. */
export interface Call { method: string; path: string; headers: Record<string, string>; body: unknown }

export const config: AuthConfig = {
  apiBase: 'https://dev.example.test/',
  app: 'ethiopiancanon',
  brand: { name: 'Test Vertical', accountName: 'your test account' },
  providers: { password: true, magicLink: true, google: null, apple: null },
  twoFactor: { rememberDevice: true },
};

export const USER = { id: 7, name: 'Jo Reader', email: 'jo@example.com' };
export const EXISTING = 'existing@example.com';
const json = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) });

export function memoryKv(): KvLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); }, del: async (k) => { data.delete(k); } };
}

/**
 * A mocked CTE account API with the real response shapes (openshelf AuthController, MagicLinkController,
 * TwoFactorController): a password account, a 2FA account, an existing email, a magic-link token.
 */
/** What /api/user adds for Account: the two-factor summary and the owned products (server shapes, UserPayload). */
export const RICH = {
  two_factor: { required: true, active: true, factors: ['email'], default_method: 'email', methods: [{ key: 'email', label: 'Email me a code' }], email_hint: 'j***@example.com', recovery_codes_left: 10 },
  entitlement: { owned_products: [{ key: 'catalogue:ethiopiancanon', app_key: 'ethiopiancanon', name: 'Ethiopian Bible unlock' }] },
};

export function fakeApi(opts: { offline?: boolean; userStatus?: number; richUser?: boolean } = {}) {
  const calls: Call[] = [];
  const sessions = new Set<string>(['tok-existing']);
  let n = 0;
  const issue = () => { const t = `tok-${++n}`; sessions.add(t); return t; };
  const fetchMock = jest.fn(async (url: string, init: { method?: string; headers: Record<string, string>; body?: string }) => {
    if (opts.offline) throw new TypeError('Network request failed');
    const u = new URL(url);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: u.pathname + u.search, headers: init.headers, body });
    const bearer = init.headers.Authorization?.replace(/^Bearer /, '');
    const route = `${method} ${u.pathname}`;
    switch (route) {
      case 'POST /api/login':
        if (body.email === 'jo@example.com' && body.password === 'Correct-horse1') return json(200, { totp_required: false, token: issue(), user: USER });
        if (body.email === 'two@example.com' && body.password === 'Correct-horse1') return json(200, { totp_required: true, challenge_token: 'chal-1', default_method: 'email', methods: [{ key: 'email', label: 'Email me a code' }, { key: 'recovery', label: 'Use a recovery code' }], email_hint: 't***@example.com', email_sent: true });
        return json(401, { message: 'Invalid credentials' });
      case 'POST /api/register':
        if (body.email === EXISTING) return json(422, { message: REGISTER_REFUSED, errors: { email: [REGISTER_REFUSED] } });
        if (!/@/.test(body.email)) return json(422, { message: 'The email field must be a valid email address.', errors: { email: ['The email field must be a valid email address.'] } });
        return json(201, { user: { id: 8, name: body.name, email: body.email }, token: issue(), totp_required: false });
      case 'POST /api/magic-link':
        return json(200, { data: { message: 'Magic link sent' } }); // the real envelope (openshelf MagicLinkController::send)
      case 'GET /auth/magic-link/ml%2Ftoken%201':
        return json(200, { totp_required: false, token: issue(), user: USER });
      case 'POST /api/2fa/verify':
        if (bearer !== 'chal-1') return json(401, { message: 'Unauthenticated.' });
        if (body.code !== '123456') return json(422, { message: 'That code is not right.' });
        return json(200, { totp_required: false, token: issue(), trusted_device: 'trusted-1', user: { id: 9, name: 'Two Step', email: 'two@example.com' } });
      case 'POST /api/2fa/email/send':
        return json(200, { sent: true });
      case 'GET /api/2fa/status':
        return json(200, { failures_hint: false });
      case 'GET /api/user':
        if (opts.userStatus) return json(opts.userStatus, { message: 'Server Error' });
        if (!bearer || !sessions.has(bearer)) return json(401, { message: 'Unauthenticated.' });
        return json(200, { data: { ...(bearer === 'tok-existing' ? USER : { ...USER, id: bearer.length }), ...(opts.richUser ? RICH : {}) } });
      case 'POST /api/auth/apple/token':
        if (body.identity_token !== 'apple-id-token') return json(401, { error: 'Apple sign-in could not be verified. Please try again.' });
        return json(200, { totp_required: false, token: issue(), user: { id: 11, name: body.name ?? 'apple', email: 'a@privaterelay.appleid.com' } });
      case 'POST /api/auth/google/token':
        if (body.id_token !== 'google-id-token') return json(401, { error: 'Google sign-in could not be verified. Please try again.' });
        return json(200, { totp_required: false, token: issue(), user: USER });
      case 'POST /api/password-setup/request-authenticated':
        return json(200, { message: 'We emailed you a link to set your password.' });
      case 'DELETE /api/user':
        if (body?.password === 'wrong') return json(403, { error: 'Please sign in again to delete your account.' });
        if (bearer) sessions.delete(bearer); // the server revokes every token on deletion
        return json(200, { data: { purge_after: '2027-01-01T00:00:00+00:00' } });
      case 'POST /api/password-setup/verify':
        if (body.token !== 'setup-tok') return json(422, { message: 'This link has expired. Ask for a new one.' });
        return json(200, { valid: true, has_password: false, totp_enrolled: false, totp_secret: 'JBSWY3DPEHPK3PXP', totp_qr_url: 'otpauth://totp/CTE:jo@example.com?secret=JBSWY3DPEHPK3PXP' });
      case 'POST /api/password-setup/complete':
        if (body.totp_code !== '123456') return json(422, { message: 'That code is not right.' });
        return json(200, { totp_required: false, token: issue(), user: USER });
      case 'POST /api/logout':
        if (bearer) sessions.delete(bearer);
        return json(200, { message: 'Logged out' });
      default:
        return json(404, { message: `No route ${route}` });
    }
  });
  return { calls, sessions, fetch: fetchMock as unknown as typeof fetch, revoke: (t: string) => sessions.delete(t) };
}

export function makeClient(api: ReturnType<typeof fakeApi>, initialToken: string | null = null) {
  let stored = initialToken;
  const session = guardedSession({ get: async () => stored, set: async (t) => { stored = t; }, clear: async () => { stored = null; } });
  const kv = memoryKv();
  const client = createAuthClient({ config, session, trustedDevice: createTrustedDevice(kv), fetch: api.fetch, headers: () => ({ 'X-App-Platform': 'android', 'X-App-Version': '1.0.0' }) });
  return { client, session, kv, token: () => stored };
}
