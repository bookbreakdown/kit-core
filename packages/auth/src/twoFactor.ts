import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthClient } from './client';
import { authErrorMessage } from './errors';
import type { AuthResult, Challenge, KvLike } from './types';

export type TwoFactorScreen = 'email' | 'totp' | 'recovery' | 'other' | 'prefer-app';
/** Set when someone asks for an authenticator app on the code screen; read once after sign-in completes. */
export const SETUP_TOTP_FLAG = 'tf:setup-totp-after';

export const asScreen = (m: string): TwoFactorScreen => (m === 'email' || m === 'totp' || m === 'recovery' ? m : 'email');
export const minCodeLength = (screen: TwoFactorScreen): number => (screen === 'recovery' ? 8 : 6);

export interface TwoFactorFlowState {
  screen: TwoFactorScreen;
  code: string;
  busy: boolean;
  error: string | null;
  /** A neutral fact for the screen to word: a code was (re)sent. */
  info: 'sent' | null;
  /** The server hinted repeated authenticator failures: offer the emailed code. */
  showTroubleEmail: boolean;
  canSubmit: boolean;
  canTryAnotherWay: boolean;
  methods: Challenge['methods'];
  emailHint: string | null;
}

/**
 * The second step of signing in on a new device, without UI: one field per screen, opening on the
 * account's default method. "Try another way" lists `challenge.methods` (the API's labels).
 * A challenge token cannot enrol anything, so "prefer an authenticator app" only leaves a flag for after sign-in.
 */
export function useTwoFactorFlow({ client, token, challenge, deviceName, kv, onResult }: {
  client: AuthClient; token: string; challenge: Challenge; deviceName: string; kv: KvLike; onResult(result: AuthResult): Promise<void>;
}) {
  const api = client.twoFactor;
  const [screen, setScreen] = useState<TwoFactorScreen>(asScreen(challenge.defaultMethod));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<'sent' | null>(null);
  const [trouble, setTrouble] = useState(false);
  const sentOnOpen = useRef(false);

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(authErrorMessage(e, client.labels)); } finally { setBusy(false); }
  }, [client.labels]);

  // The server emails the code itself at sign-in when email is the default. Only ask again when it says it did not.
  useEffect(() => {
    if (sentOnOpen.current) return;
    sentOnOpen.current = true;
    if (challenge.defaultMethod === 'email' && !challenge.emailSent) void run(async () => { await api.emailSend(token); });
  }, [api, challenge, run, token]);

  const go = useCallback((next: TwoFactorScreen) => { setScreen(next); setCode(''); setError(null); setInfo(null); }, []);
  const resend = useCallback(() => run(async () => { await api.emailSend(token); setInfo('sent'); }), [api, run, token]);
  const choose = useCallback((key: string) => {
    if (key === 'email') { go('email'); return run(async () => { await api.emailSend(token); setInfo('sent'); }); }
    go(asScreen(key));
    return Promise.resolve();
  }, [api, go, run, token]);

  const submit = useCallback(() => run(async () => {
    const method = screen;
    try {
      await onResult(await api.verify(token, { method, code: code.trim(), device_name: deviceName || undefined }));
    } catch (e) {
      if (method === 'totp') { try { const s = await api.status(token); setTrouble(s.failures_hint === true); } catch { /* the hint is optional */ } }
      throw e;
    }
  }), [api, code, deviceName, onResult, run, screen, token]);

  const preferApp = useCallback(() => { void kv.set(SETUP_TOTP_FLAG, '1').catch(() => {}); go('prefer-app'); }, [go, kv]);
  const back = useCallback(() => kv.del(SETUP_TOTP_FLAG).catch(() => {}), [kv]);

  const state: TwoFactorFlowState = {
    screen, code, busy, error, info,
    showTroubleEmail: screen === 'totp' && trouble && challenge.methods.some((m) => m.key === 'email'),
    canSubmit: (screen === 'email' || screen === 'totp' || screen === 'recovery') && code.trim().length >= minCodeLength(screen),
    canTryAnotherWay: challenge.methods.length > 1,
    methods: challenge.methods,
    emailHint: challenge.emailHint,
  };
  return { ...state, setCode, submit, resend, choose, tryAnotherWay: () => go('other'), backToDefault: () => go(asScreen(challenge.defaultMethod)), preferApp, continueAfterPrefer: () => go('email'), back };
}
