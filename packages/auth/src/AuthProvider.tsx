import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AuthClient, BonusAuthInput } from './client';
import { ApiError } from './errors';
import { createAuthFlows } from './flows';
import { parseUser } from './parse';
import { SETUP_TOTP_FLAG } from './twoFactor';
import type { AuthOutcome, AuthResult, AuthUser, Challenge, KvLike } from './types';

export interface DeletedAccount { purgeAfter: string; restoreToken: string; email?: string }

export interface AuthState<U extends AuthUser = AuthUser> {
  status: 'restoring' | 'signed-out' | 'signed-in';
  user: U | null;
  offline: boolean;
  /** The sign-in surface is open with this message (empty string = the screen's default copy). */
  sheet: { open: boolean; message: string; sourceBook?: string | null };
  deleted: DeletedAccount | null;
  challengeToken: string | null;
  challenge: Challenge | null;
  /** A sign-up met an existing account: the screens show "welcome back" sign-in with this email. */
  returning: { email: string; message: string } | null;
  /** The person asked for an authenticator app on the code screen: after sign-in, open security setup. */
  securitySetupPending: boolean;
}

export interface AuthActions<U extends AuthUser = AuthUser> {
  openAuth(message?: string, intent?: { sourceBook?: string | null }): void;
  closeAuth(): void;
  /** Back to the first step with the surface still open: drops a challenge, "welcome back" or deleted-account state. */
  resetFlow(): void;
  signIn(email: string, password: string, bonus?: BonusAuthInput): Promise<AuthOutcome['kind']>;
  signUp(name: string, email: string, password: string, bonus?: BonusAuthInput): Promise<AuthOutcome['kind']>;
  sendMagicLink(email: string): Promise<{ message: string }>;
  verifyMagicLink(token: string): Promise<AuthOutcome['kind']>;
  signInWithGoogle(idToken: string): Promise<AuthOutcome['kind']>;
  signInWithApple(identityToken: string, name?: string | null): Promise<AuthOutcome['kind']>;
  restoreAccount(): Promise<AuthOutcome['kind']>;
  /** Store a session token and load the user. */
  login(token: string): Promise<U>;
  /** Apply any auth answer: session, challenge, or deleted account. */
  applyAuthResult(result: AuthResult, email?: string): Promise<'signed-in' | 'challenge' | 'deleted'>;
  logout(): Promise<void>;
  refreshUser(): Promise<U | null>;
  /** Apply an authoritative user returned by a write, without a follow-up GET. */
  acceptUser(user: U): Promise<void>;
  deviceName(): Promise<string>;
  clearSecuritySetup(): void;
}

export interface AuthProviderProps<U extends AuthUser = AuthUser> {
  client: AuthClient;
  /** The host's key/value store (last user cache, the setup flag). */
  kv: KvLike;
  /** `platform:deviceId`, sent as device_name so the account lists this device. */
  deviceName(): Promise<string>;
  /** Validate the host's richer user (entitlement, two-factor summary …). Default: id, name, email. */
  parseUser?: (json: unknown, path: string) => U;
  /** Called in the same tick as any identity change away from a signed-in user (clear caches here). */
  onIdentityChange?(next: U | null, previous: number | null): void;
  /** A session answer carrying everything the host needs (e.g. a user snapshot): return the user to skip GET /api/user. */
  acceptSession?(result: Extract<AuthResult, { kind: 'session' }>): U | null;
  onLogout?(): Promise<void> | void;
  children: ReactNode;
}

const Ctx = createContext<(AuthState & AuthActions) | null>(null);
const USER_CACHE = 'user:last';

/** The account last signed in on this device, before the server has answered; null when there is none. */
export async function lastUserId(kv: KvLike): Promise<string | null> {
  const id = (JSON.parse(await kv.get(USER_CACHE) ?? 'null') as { id?: unknown } | null)?.id;
  return typeof id === 'number' ? String(id) : null;
}

/** Session at boot (silent 401 → signed out; network error → keep + offline), sign-in/out, and the sign-in surface's state. */
export function AuthProvider<U extends AuthUser = AuthUser>(props: AuthProviderProps<U>) {
  const { client, kv, children } = props;
  const session = client.session;
  const parse = (props.parseUser ?? (parseUser as unknown as (json: unknown, path: string) => U));
  const propsRef = useRef(props); propsRef.current = props;
  const flows = useMemo(() => createAuthFlows(client), [client]);
  const [state, setState] = useState<AuthState<U>>({ status: 'restoring', user: null, offline: false, sheet: { open: false, message: '' }, deleted: null, challengeToken: null, challenge: null, returning: null, securitySetupPending: false });
  const loggingOut = useRef(false);
  const userIdRef = useRef<number | null>(null);
  const cacheSerial = useRef<Promise<unknown>>(Promise.resolve());

  const cacheUser = useCallback((u: U | null, generation = session.generation()) => {
    const write = async () => { if (session.generation() !== generation) return; if (u) await kv.set(USER_CACHE, JSON.stringify(u)); else await kv.del(USER_CACHE); };
    const next = cacheSerial.current.then(write, write); cacheSerial.current = next; return next;
  }, [kv, session]);

  const applyUser = useCallback((u: U | null) => {
    const nextId = u?.id ?? null;
    if (userIdRef.current !== null && userIdRef.current !== nextId) propsRef.current.onIdentityChange?.(u, userIdRef.current);
    userIdRef.current = nextId;
    setState((s) => ({ ...s, status: u ? 'signed-in' : 'signed-out', user: u, offline: false }));
  }, []);

  const announceSignedOut = useCallback(() => { if (!loggingOut.current) setState((s) => ({ ...s, sheet: { open: true, message: client.labels.signedOut } })); }, [client.labels]);

  const refreshUser = useCallback(async (): Promise<U | null> => {
    const token = await session.get();
    const generation = session.generation();
    if (!token) { applyUser(null); return null; }
    try {
      const u = await client.auth.user(parse);
      if (session.generation() !== generation || await session.get() !== token) return null;
      applyUser(u);
      await cacheUser(u, generation).catch(() => {});
      return u;
    } catch (e) {
      if (session.generation() !== generation || await session.get() !== token) return null;
      if (e instanceof ApiError && e.status === 401) {
        const cleared = await session.clearIfCurrent(token, generation);
        if (cleared === false || session.generation() !== cleared) return null;
        await cacheUser(null, cleared);
        if (session.generation() !== cleared) return null;
        applyUser(null); announceSignedOut(); return null;
      }
      // Network or server trouble: keep the session and the last user the server sent.
      const raw = await kv.get(USER_CACHE).catch(() => null);
      let cached: U | null = null;
      try { cached = raw ? parse(JSON.parse(raw), USER_CACHE) : null; } catch { cached = null; }
      if (cached) { applyUser(cached); setState((s) => ({ ...s, offline: true })); return cached; }
      setState((s) => ({ ...s, status: s.user ? 'signed-in' : 'signed-out', offline: true }));
      return null;
    }
  }, [announceSignedOut, applyUser, cacheUser, client, kv, parse, session]);

  useEffect(() => { void refreshUser(); }, [refreshUser]);

  useEffect(() => client.onUnauthorized(async (e) => {
    // Our own logout's call may 401 (the token is already gone, e.g. after deleting the account): logout clears
    // the session itself and must not announce "signed out because your settings changed".
    if (loggingOut.current) return;
    // The token was revoked elsewhere (password reset, sign-out on another device): sign out quietly.
    const cleared = await session.clearIfCurrent(e.token, e.generation);
    if (cleared === false || session.generation() !== cleared) return;
    await cacheUser(null, cleared);
    if (session.generation() !== cleared) return;
    applyUser(null);
    announceSignedOut();
  }), [announceSignedOut, applyUser, cacheUser, client, session]);

  const finishSignIn = useCallback(async (u: U, generation: number) => {
    applyUser(u);
    await cacheUser(u, generation);
    const setup = (await kv.get(SETUP_TOTP_FLAG).catch(() => null)) === '1';
    if (setup) await kv.del(SETUP_TOTP_FLAG).catch(() => {});
    setState((s) => ({ ...s, sheet: { open: false, message: '' }, deleted: null, challengeToken: null, challenge: null, returning: null, securitySetupPending: setup }));
  }, [applyUser, cacheUser, kv]);

  const login = useCallback(async (token: string): Promise<U> => {
    const saving = session.set(token); const generation = session.generation(); await saving;
    const u = await client.auth.user(parse);
    if (session.generation() !== generation) throw new ApiError(409, client.labels.accountChanged, '/api/user');
    await finishSignIn(u, generation);
    return u;
  }, [client, finishSignIn, parse, session]);

  const applyAuthResult = useCallback(async (result: AuthResult, email?: string): Promise<'signed-in' | 'challenge' | 'deleted'> => {
    if (result.kind === 'deleted') { setState((s) => ({ ...s, deleted: { purgeAfter: result.purgeAfter, restoreToken: result.restoreToken, email }, sheet: { open: true, message: s.sheet.message } })); return 'deleted'; }
    if (result.kind === 'challenge') { setState((s) => ({ ...s, challengeToken: result.challengeToken, challenge: result.challenge, sheet: { open: true, message: s.sheet.message } })); return 'challenge'; }
    if (result.trustedDevice && client.trustedDevice) await client.trustedDevice.remember(result.trustedDevice);
    const accepted = propsRef.current.acceptSession?.(result) ?? null;
    if (accepted) {
      const saving = session.set(result.token); const generation = session.generation(); await saving;
      if (session.generation() !== generation) return 'signed-in';
      await finishSignIn(accepted, generation);
      return 'signed-in';
    }
    await login(result.token);
    return 'signed-in';
  }, [client, finishSignIn, login, session]);

  const apply = useCallback(async (outcome: AuthOutcome, email?: string): Promise<AuthOutcome['kind']> => {
    if (outcome.kind === 'returning') { setState((s) => ({ ...s, returning: { email: outcome.email, message: outcome.message }, sheet: { ...s.sheet, open: true } })); return 'returning'; }
    const r = await applyAuthResult(outcome, email);
    return r === 'signed-in' ? 'session' : r;
  }, [applyAuthResult]);

  const logout = useCallback(async () => {
    loggingOut.current = true;
    try {
      const token = await session.get(); const generation = session.generation();
      try { await client.auth.logout(); } catch { /* the token may already be gone */ }
      const cleared = token ? await session.clearIfCurrent(token, generation) : false;
      if (token && (cleared === false || session.generation() !== cleared)) return;
      await cacheUser(null);
      if (token && session.generation() !== cleared) return;
      applyUser(null);
      await propsRef.current.onLogout?.();
    } finally { loggingOut.current = false; }
  }, [applyUser, cacheUser, client, session]);

  const deviceName = useCallback(() => propsRef.current.deviceName(), []);

  const api = useMemo<AuthActions<U>>(() => ({
    openAuth: (message = '', intent) => setState((s) => ({ ...s, sheet: { open: true, message, sourceBook: intent?.sourceBook ?? null } })),
    closeAuth: () => { void kv.del(SETUP_TOTP_FLAG).catch(() => {}); setState((s) => ({ ...s, sheet: { open: false, message: '' }, challengeToken: null, challenge: null, returning: null })); },
    signIn: async (email, password, bonus) => apply(await flows.signIn(email, password, await deviceName(), bonus), email),
    signUp: async (name, email, password, bonus) => apply(await flows.signUp(name, email, password, await deviceName(), bonus), email),
    sendMagicLink: (email) => flows.sendMagicLink(email),
    verifyMagicLink: async (token) => apply(await flows.verifyMagicLink(token, await deviceName())),
    signInWithGoogle: async (idToken) => apply(await flows.signInWithGoogle(idToken, await deviceName())),
    signInWithApple: async (identityToken, name) => apply(await flows.signInWithApple(identityToken, name, await deviceName())),
    resetFlow: () => { void kv.del(SETUP_TOTP_FLAG).catch(() => {}); setState((s) => ({ ...s, challengeToken: null, challenge: null, returning: null, deleted: null })); },
    restoreAccount: async () => {
      const d = state.deleted;
      if (!d) throw new Error('There is no deleted account to restore.');
      return apply(await flows.restore(d.restoreToken, await deviceName()), d.email);
    },
    login, applyAuthResult, logout, refreshUser, deviceName,
    acceptUser: async (user) => { applyUser(user); await cacheUser(user); },
    clearSecuritySetup: () => setState((s) => ({ ...s, securitySetupPending: false })),
  }), [apply, applyAuthResult, applyUser, cacheUser, deviceName, flows, kv, login, logout, refreshUser, state.deleted]);

  const value = useMemo(() => ({ ...state, ...api }), [state, api]);
  return <Ctx.Provider value={value as unknown as AuthState & AuthActions}>{children}</Ctx.Provider>;
}

export function useAuthIfMounted<U extends AuthUser = AuthUser>(): (AuthState<U> & AuthActions<U>) | null {
  return useContext(Ctx) as unknown as (AuthState<U> & AuthActions<U>) | null;
}

export function useAuth<U extends AuthUser = AuthUser>(): AuthState<U> & AuthActions<U> {
  const v = useAuthIfMounted<U>();
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
