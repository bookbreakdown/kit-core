import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useAuth } from '../AuthProvider';
import { authErrorMessage } from '../errors';
import { signInWithProvider, type ExternalProvider } from '../providerHandoff';
import type { AuthOutcome, KvLike } from '../types';
import { AppleButton } from './AppleButton';
import { useAuthUi } from './context';
import { GoogleButton } from './GoogleButton';
import { Btn, ErrorLine, Field, Stack, Txt } from './primitives';
import { TwoFactorScreen } from './TwoFactorScreen';

export type SignInStep = 'start' | 'email' | 'password' | 'magic-link-sent' | 'reset-sent' | 'returning' | '2fa' | 'deleted';

const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

/**
 * Sign in and sign up, one surface: providers, then email (magic link or password), "welcome back" for an email
 * that already has an account, the second step, and restoring a deleted account. Which step shows follows the
 * provider's state (challenge, returning, deleted) — the server decides those; this only renders them.
 * A provider button shows only when its config is complete and this platform can run it.
 */
export function SignInFlow({ kv, initialMode = 'signin', onSignedIn, brandHeading }: {
  kv: KvLike; initialMode?: 'signin' | 'signup'; onSignedIn?(): void; brandHeading?: string;
}) {
  const auth = useAuth();
  const { client, copy, buttons, colors, theme, providerHandoff } = useAuthUi();
  const [step, setStep] = useState<SignInStep>('start');
  const [register, setRegister] = useState(initialMode === 'signup');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [device, setDevice] = useState('');
  useEffect(() => { void auth.deviceName().then(setDevice); }, [auth]);

  // The provider's state picks the step: a challenge, a returning email, a deleted account.
  useEffect(() => {
    if (auth.deleted) setStep('deleted');
    else if (auth.challengeToken && auth.challenge) setStep('2fa');
    else if (auth.returning) { setStep('returning'); setEmail(auth.returning.email); setRegister(false); setPassword(''); }
  }, [auth.deleted, auth.challengeToken, auth.challenge, auth.returning]);

  const run = async (fn: () => Promise<AuthOutcome['kind'] | void>) => {
    setBusy(true); setError(null);
    try { const kind = await fn(); if (kind === 'session') onSignedIn?.(); }
    catch (e) { setError(authErrorMessage(e, client.labels)); }
    finally { setBusy(false); }
  };
  const externalGoogle = providerHandoff?.providers.includes('google');
  const externalApple = providerHandoff?.providers.includes('apple');
  const signInExternal = (provider: ExternalProvider) => run(async () => {
    if (!providerHandoff) return;
    const generation = client.session.generation();
    const result = await signInWithProvider(client, providerHandoff, provider, await auth.deviceName());
    if (!result) return;
    if (client.session.generation() !== generation) throw new Error(client.labels.accountChanged);
    const outcome = await auth.applyAuthResult(result);
    return outcome === 'signed-in' ? 'session' : outcome;
  });
  const go = (s: SignInStep) => { setError(null); setStep(s); };
  const restart = () => { auth.resetFlow(); setPassword(''); go('start'); };

  const submitPassword = () => run(() => register
    ? auth.signUp(name.trim() || email.trim().split('@')[0], email, password)
    : auth.signIn(email, password));
  const sendLink = () => run(async () => { await auth.sendMagicLink(email); go('magic-link-sent'); });
  const forgot = () => run(async () => { await client.auth.passwordSetupRequest(email.trim()); go('reset-sent'); });
  const title = step === 'deleted' ? copy.titleDeleted : step === 'returning' ? copy.titleWelcomeBack : step === '2fa' ? copy.titleTwoFactor : register ? copy.titleCreate : copy.titleSignIn;
  const fieldStyle = brandHeading ? { borderColor: colors.muted, ...(Platform.OS === 'web' ? { backgroundColor: '#fff' } : {}) } : undefined;
  const showBrandedStart = !!brandHeading && step === 'start';
  const continueWithEmail = () => {
    if (showBrandedStart && !looksLikeEmail(email)) return;
    go(buttons.magicLink ? 'email' : 'password');
  };
  const heading = (
    <>
      {showBrandedStart ? null : <Txt variant="title" testID="auth-title" style={brandHeading ? { ...styles.title, fontFamily: theme.fonts.sans } : undefined}>{title}</Txt>}
      {auth.sheet.message && step === 'start' ? <Txt variant="muted" testID="auth-message" style={brandHeading ? styles.center : undefined}>{auth.sheet.message}</Txt> : null}
      {step === 'start' ? <Txt variant="muted" testID="auth-intro" style={brandHeading ? styles.center : undefined}>{brandHeading ? `Create your free ${brandHeading.replace(/^The /, '')} account to listen, save books and keep your place on every device.` : copy.intro}</Txt> : null}
    </>
  );

  return (
    <Stack testID={`auth-step-${step}`}>
      {brandHeading ? (
        <View style={styles.heading}>
          <View style={styles.brandRow}>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.bookIcon}>
              <View style={[styles.bookPage, { borderColor: colors.text }]} />
              <View style={[styles.bookPage, { borderColor: colors.text }]} />
            </View>
            <Txt style={{ ...styles.brand, fontFamily: theme.fonts.serif }}>{brandHeading}</Txt>
          </View>
          {showBrandedStart ? <Txt variant="muted" style={styles.endorsement}>Brought to you by Clear Text Editions</Txt> : null}
          {heading}
        </View>
      ) : heading}

      {step === 'start' ? (<>
        {externalGoogle ? <Btn label={copy.continueWithGoogle} variant="google" onPress={() => void signInExternal('google')} loading={busy} testID="auth-google" />
          : buttons.google ? <GoogleButton busy={busy} onToken={(t) => void run(() => auth.signInWithGoogle(t))} onError={setError} /> : null}
        {externalApple ? <Btn label={copy.continueWithApple} variant="apple" onPress={() => void signInExternal('apple')} loading={busy} testID="auth-apple" />
          : buttons.apple ? <AppleButton busy={busy} onToken={(t, n) => void run(() => auth.signInWithApple(t, n))} onError={setError} /> : null}
        {externalApple ? <Txt variant="muted">Already have an account? Sign in the usual way, then link Apple in Account to keep your purchases and progress.</Txt> : null}
        {showBrandedStart ? <>
          {buttons.google || buttons.apple || externalGoogle || externalApple ? <View style={styles.divider}>
            <View style={[styles.dividerRule, { backgroundColor: colors.border }]} />
            <Txt variant="muted" style={styles.endorsement}>OR</Txt>
            <View style={[styles.dividerRule, { backgroundColor: colors.border }]} />
          </View> : null}
          <Field label="Email address" placeholder="Email address" hideLabel value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" style={fieldStyle} testID="auth-start-email" onSubmitEditing={continueWithEmail} />
        </> : null}
        <Btn label={copy.continueWithEmail} variant={showBrandedStart ? 'dark' : 'primary'} onPress={continueWithEmail} disabled={busy} testID="auth-continue-email" />
        {showBrandedStart ? null : <Btn label={register ? copy.haveAccount : copy.noAccount} variant="ghost" onPress={() => setRegister((r) => !r)} testID="auth-toggle-register" />}
      </>) : null}

      {step === 'email' ? (<>
        <Field label={copy.email} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" style={fieldStyle}
          placeholder={copy.emailPlaceholder} testID="auth-email" onSubmitEditing={() => { if (looksLikeEmail(email)) void sendLink(); }} />
        <Txt variant="muted">{copy.magicLinkHint}</Txt>
        <Btn label={copy.sendMagicLink} onPress={() => void sendLink()} loading={busy} disabled={!looksLikeEmail(email)} testID="auth-magic-link" />
        {buttons.password ? <Btn label={copy.usePassword} variant="ghost" onPress={() => go('password')} disabled={!looksLikeEmail(email)} testID="auth-use-password" /> : null}
        <Btn label={copy.back} variant="ghost" onPress={() => go('start')} testID="auth-back" />
      </>) : null}

      {step === 'password' || step === 'returning' ? (<>
        {step === 'returning' && auth.returning ? <Txt testID="auth-returning">{auth.returning.message}</Txt> : null}
        {step === 'password' && !buttons.magicLink
          ? <Field label={copy.email} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder={copy.emailPlaceholder} style={fieldStyle} testID="auth-email" />
          : <Txt variant="muted" testID="auth-email-shown">{email}</Txt>}
        {register && step === 'password' ? <Field label={copy.name} value={name} onChangeText={setName} placeholder={copy.namePlaceholder} autoComplete="name" style={fieldStyle} testID="auth-name" /> : null}
        <Field label={copy.password} value={password} onChangeText={setPassword} secureTextEntry placeholder={copy.passwordPlaceholder}
          autoComplete={register ? 'new-password' : 'current-password'} style={fieldStyle} testID="auth-password" onSubmitEditing={() => { if (password) void submitPassword(); }} />
        <Btn label={register && step === 'password' ? copy.createAccount : copy.signIn} onPress={() => void submitPassword()} loading={busy}
          disabled={!looksLikeEmail(email) || password.length < (register ? 8 : 1)} testID="auth-submit" />
        {step === 'returning' && buttons.magicLink ? <Btn label={copy.useMagicLink} variant="secondary" onPress={() => void sendLink()} disabled={busy} testID="auth-magic-link" /> : null}
        {step === 'password' ? <Btn label={register ? copy.haveAccount : copy.noAccount} variant="ghost" onPress={() => setRegister((r) => !r)} testID="auth-toggle-register" /> : null}
        {!register || step === 'returning' ? <Btn label={copy.forgotPassword} variant="ghost" onPress={() => void forgot()} disabled={!looksLikeEmail(email) || busy} testID="auth-forgot" /> : null}
        <Btn label={copy.back} variant="ghost" onPress={step === 'returning' ? restart : () => go(buttons.magicLink ? 'email' : 'start')} testID="auth-back" />
      </>) : null}

      {step === 'magic-link-sent' || step === 'reset-sent' ? (<>
        <Txt testID="auth-sent">{step === 'magic-link-sent' ? copy.magicLinkSent(email.trim()) : copy.resetSent(email.trim())}</Txt>
        <Btn label={copy.back} variant="ghost" onPress={() => go('start')} testID="auth-back" />
      </>) : null}

      {step === '2fa' && auth.challengeToken && auth.challenge ? (
        <TwoFactorScreen token={auth.challengeToken} challenge={auth.challenge} deviceName={device} kv={kv}
          onResult={async (r) => { const k = await auth.applyAuthResult(r, email); if (k === 'signed-in') onSignedIn?.(); }} onBack={restart} />
      ) : null}

      {step === 'deleted' && auth.deleted ? (<>
        <Txt testID="auth-deleted">{copy.deletedBody(new Date(auth.deleted.purgeAfter).toLocaleDateString())}</Txt>
        <Btn label={copy.restore} onPress={() => void run(() => auth.restoreAccount())} loading={busy} testID="auth-restore" />
        <Btn label={copy.notNow} variant="ghost" onPress={() => { restart(); auth.closeAuth(); }} testID="auth-back" />
      </>) : null}

      <ErrorLine error={error} testID="auth-error" />
    </Stack>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 8, marginBottom: 12 },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  brand: { textAlign: 'center', flexShrink: 1, fontSize: 22, lineHeight: 27, fontWeight: '600' },
  bookIcon: { width: 17, height: 15, flexDirection: 'row' },
  bookPage: { flex: 1, borderWidth: 1.5, borderRadius: 2 },
  endorsement: { textAlign: 'center', fontSize: 12, lineHeight: 17 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 },
  dividerRule: { flex: 1, height: StyleSheet.hairlineWidth },
  title: { textAlign: 'center', fontSize: 19, lineHeight: 26 },
  center: { textAlign: 'center' },
});
