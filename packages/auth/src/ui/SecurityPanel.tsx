import { useCallback, useEffect, useState } from 'react';
import { Image, Platform } from 'react-native';
import { useAuth } from '../AuthProvider';
import { authErrorMessage } from '../errors';
import { useAuthUi } from './context';
import { Btn, ErrorLine, Field, Stack, Txt } from './primitives';

/** The account's two-factor summary as the server sends it on `/api/user` (`two_factor`). */
export interface TwoFactorSummary { required: boolean; active: boolean; default_method: string | null; email_hint: string | null; recovery_codes_left: number }

export function twoFactorOf(user: unknown): TwoFactorSummary | null {
  const tf = (user as { two_factor?: unknown } | null)?.two_factor;
  if (!tf || typeof tf !== 'object') return null;
  const t = tf as Record<string, unknown>;
  return { required: t.required === true, active: t.active === true, default_method: typeof t.default_method === 'string' ? t.default_method : null,
    email_hint: typeof t.email_hint === 'string' ? t.email_hint : null, recovery_codes_left: typeof t.recovery_codes_left === 'number' ? t.recovery_codes_left : 0 };
}

type View_ = 'home' | 'turn-on' | 'totp-setup' | 'proof' | 'codes' | 'confirm-signout';
type Action = 'disable' | 'use-email' | 'codes';

/**
 * Account → Extra security, over `client.twoFactor`. Every change that needs proof asks for a code from the
 * account's default method first. Whether it may be turned off (`required`) is the server's answer.
 */
export function SecurityPanel({ startAt = 'home', onClose }: { startAt?: View_; onClose(): void }) {
  const auth = useAuth();
  const { client, copy, renderQr, copyText } = useAuthUi();
  const api = client.twoFactor;
  const tf = twoFactorOf(auth.user);
  const method = tf?.default_method ?? 'email';
  const hint = tf?.email_hint ?? copy.email.toLowerCase();
  const [view, setView] = useState<View_>(startAt);
  const [action, setAction] = useState<Action | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [qr, setQr] = useState<{ secret: string; svg: string } | null>(null);

  const run = useCallback(async (fn: () => Promise<void>) => { setBusy(true); setError(null); try { await fn(); } catch (e) { setError(authErrorMessage(e, client.labels)); } finally { setBusy(false); } }, [client.labels]);
  const go = (v: View_) => { setView(v); setCode(''); setError(null); setInfo(null); };
  const sendEmail = () => run(async () => { await api.emailSend(); });
  const prove = (a: Action) => { setAction(a); go('proof'); if (method === 'email') void sendEmail(); };
  const turnOn = () => { go('turn-on'); void sendEmail(); };
  const beginTotp = () => { go('totp-setup'); void run(async () => { const r = await api.totpBegin(); setQr({ secret: r.secret, svg: r.qr_svg }); }); };
  useEffect(() => { if (startAt === 'totp-setup') beginTotp(); /* once, on open */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = () => run(async () => {
    const c = code.trim();
    if (view === 'turn-on') { await api.emailConfirm(c); await auth.refreshUser(); go('home'); setInfo(copy.securityOnNow); }
    else if (view === 'totp-setup') { const r = await api.totpConfirm(c); await auth.refreshUser(); setCodes(r.recovery_codes ?? null); go(r.recovery_codes?.length ? 'codes' : 'home'); }
    else if (view === 'proof' && action === 'disable') { await api.disable(method, c); await auth.refreshUser(); go('home'); setInfo(copy.securityOffNow); }
    else if (view === 'proof' && action === 'use-email') { await api.useEmail(method, c); await auth.refreshUser(); go('home'); setInfo(copy.emailNow); }
    else if (view === 'proof' && action === 'codes') { const r = await api.recoveryCodes(method, c); await auth.refreshUser(); setCodes(r.recovery_codes ?? null); go('codes'); }
  });

  const codeField = (label: string) => (<>
    <Field label={label} value={code} onChangeText={setCode} keyboardType="number-pad" autoFocus autoComplete="one-time-code" maxLength={8} testID="security-code" onSubmitEditing={() => void submit()} />
    <ErrorLine error={error} testID="security-error" />
    <Btn label={copy.continue} onPress={() => void submit()} loading={busy} disabled={code.trim().length < 6} testID="security-confirm" />
    <Btn label={copy.back} variant="ghost" onPress={() => go('home')} testID="security-back" />
  </>);

  if (view === 'turn-on') return <Stack testID="security-turn-on"><Txt>{copy.turnOnBody(hint)}</Txt>{codeField(copy.codeLabel)}</Stack>;
  if (view === 'totp-setup') {
    return (
      <Stack testID="security-totp-setup">
        <Txt>{copy.scanBody}</Txt>
        {qr ? (renderQr ? renderQr({ svg: qr.svg }) : Platform.OS === 'web'
          ? <Image testID="security-qr" accessibilityLabel={copy.scanBody} source={{ uri: `data:image/svg+xml;utf8,${encodeURIComponent(qr.svg)}` }} style={{ width: 200, height: 200, alignSelf: 'center' }} />
          : null) : null}
        {qr ? <Txt selectable testID="security-secret">{copy.key(qr.secret)}</Txt> : null}
        {codeField(copy.codeLabel)}
      </Stack>
    );
  }
  if (view === 'proof') return <Stack testID="security-proof"><Txt>{method === 'totp' ? copy.proveBodyApp : copy.proveBody(hint)}</Txt>{codeField(copy.codeLabel)}</Stack>;
  if (view === 'codes') {
    const copyAll = async () => {
      const text = (codes ?? []).join('\n');
      try {
        if (copyText) await copyText(text);
        else await (globalThis as unknown as { navigator?: { clipboard?: { writeText(t: string): Promise<void> } } }).navigator?.clipboard?.writeText(text);
        setInfo(copy.copied);
      } catch { setInfo(null); }
    };
    return (
      <Stack testID="security-codes">
        <Txt variant="heading">{copy.codesTitle}</Txt>
        <Txt>{copy.codesBody}</Txt>
        {(codes ?? []).map((c) => <Txt key={c} selectable testID="security-recovery-code">{c}</Txt>)}
        {info ? <Txt variant="info">{info}</Txt> : null}
        <Btn label={copy.copyCodes} variant="secondary" onPress={() => void copyAll()} testID="security-copy-codes" />
        <Btn label={copy.codesSaved} onPress={() => { setCodes(null); go('home'); }} testID="security-codes-done" />
      </Stack>
    );
  }
  if (view === 'confirm-signout') {
    return (
      <Stack testID="security-confirm-signout">
        <Txt>{copy.signOutEverywhereBody}</Txt>
        <ErrorLine error={error} testID="security-error" />
        <Btn label={copy.signOutEverywhere} variant="danger" onPress={() => void run(async () => { await api.signOutEverywhere(); await auth.logout(); onClose(); })} loading={busy} testID="security-signout-yes" />
        <Btn label={copy.cancel} variant="ghost" onPress={() => go('home')} testID="security-back" />
      </Stack>
    );
  }
  const status = !tf?.active ? copy.securityOff : tf.default_method === 'totp' ? copy.securityOnApp : copy.securityOnEmail;
  return (
    <Stack testID="security-home">
      <Txt variant="heading" testID="security-status">{status}</Txt>
      {tf?.required ? <Txt testID="security-required-note">{copy.securityRequired}</Txt> : null}
      {!tf?.active ? <Btn label={copy.turnOn} onPress={turnOn} testID="security-turn-on-btn" /> : null}
      {method !== 'totp' || !tf?.active ? <Btn label={copy.setUpApp} variant="secondary" onPress={beginTotp} testID="security-setup-totp" /> : null}
      {tf?.active && method === 'totp' ? <Btn label={copy.useEmailInstead} variant="secondary" onPress={() => prove('use-email')} testID="security-use-email" /> : null}
      {tf?.active ? <Btn label={copy.newRecoveryCodes} variant="secondary" onPress={() => prove('codes')} testID="security-new-codes" /> : null}
      {tf?.active ? <Txt variant="muted">{copy.recoveryLeft(tf.recovery_codes_left)}</Txt> : null}
      {tf?.active && !tf.required ? <Btn label={copy.turnOff} variant="secondary" onPress={() => prove('disable')} testID="security-turn-off" /> : null}
      <Btn label={copy.signOutEverywhere} variant="secondary" onPress={() => go('confirm-signout')} testID="security-signout" />
      {info ? <Txt variant="info" testID="security-info">{info}</Txt> : null}
      <ErrorLine error={error} testID="security-error" />
      <Btn label={copy.done} variant="ghost" onPress={onClose} testID="security-done" />
    </Stack>
  );
}
