import { useEffect, useState } from 'react';
import { useAuth } from '../AuthProvider';
import { linkProvider } from '../providerHandoff';
import { ApiError, authErrorMessage } from '../errors';
import { useAuthUi } from './context';
import { Btn, Card, ErrorLine, Field, Row, Stack, Txt } from './primitives';
import { SecurityPanel, twoFactorOf } from './SecurityPanel';

/** What the account owns, as `/api/user` sends it (`entitlement.owned_products`): shown as given, never derived. */
export function ownedProductsOf(user: unknown): { key: string; name: string }[] {
  const list = (user as { entitlement?: { owned_products?: unknown } } | null)?.entitlement?.owned_products;
  return Array.isArray(list) ? list.filter((p): p is { key: string; name: string } => !!p && typeof p.key === 'string' && typeof p.name === 'string') : [];
}

type Panel = 'home' | 'security' | 'delete' | 'deleted';

/**
 * Manage account: who is signed in, sign-in methods (email link, password by email, extra security), purchases,
 * and deletion (30-day window, restore by signing in). The host adds anything app-specific through `children`
 * (preferences, legal links) and the store restore through `onRestorePurchases`.
 */
export function ManageAccount({ onRestorePurchases, children }: { onRestorePurchases?: () => Promise<string | void>; children?: React.ReactNode }) {
  const auth = useAuth();
  const { client, copy, providerHandoff } = useAuthUi();
  const [panel, setPanel] = useState<Panel>('home');
  const [startAt, setStartAt] = useState<'home' | 'totp-setup'>('home');
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [reauth, setReauth] = useState(false);
  const [purgeAfter, setPurgeAfter] = useState<string | null>(null);

  // "Prefer an authenticator app?" while signing in: open its setup now that there is a full session.
  useEffect(() => { if (auth.securitySetupPending) { setStartAt('totp-setup'); setPanel('security'); auth.clearSecuritySetup(); } }, [auth, auth.securitySetupPending]);

  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(null); setInfo(null); try { await fn(); } catch (e) { setError(authErrorMessage(e, client.labels)); } finally { setBusy(false); } };

  if (panel === 'deleted') {
    return <Card testID="account-deleted"><Txt>{copy.deletedDone(purgeAfter ? new Date(purgeAfter).toLocaleDateString() : '—')}</Txt></Card>;
  }
  if (auth.status !== 'signed-in' || !auth.user) {
    return <Stack testID="account-signed-out"><Btn label={copy.signIn} onPress={() => auth.openAuth()} testID="account-signin" /></Stack>;
  }
  const user = auth.user;
  if (panel === 'security') return <Card testID="account-security-panel"><SecurityPanel startAt={startAt} onClose={() => { setStartAt('home'); setPanel('home'); }} /></Card>;
  if (panel === 'delete') {
    const submit = () => run(async () => {
      setReauth(false);
      try {
        const r = await client.account.deleteAccount(password || null);
        setPurgeAfter(r.purgeAfter); setPanel('deleted');
        await auth.logout();
        // A host that swaps to sign-in when signed out still says what happened: the surface opens with this sentence.
        auth.openAuth(copy.deletedDone(r.purgeAfter ? new Date(r.purgeAfter).toLocaleDateString() : '—'));
      } catch (e) { if (e instanceof ApiError && e.status === 403) setReauth(true); else throw e; }
    });
    return (
      <Stack testID="account-delete">
        <Txt variant="title">{copy.deleteTitle}</Txt>
        <Txt>{copy.deleteBody(user.email)}</Txt>
        <Field label={copy.deleteConfirmPassword} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" testID="delete-password" />
        <Txt variant="muted">{copy.deleteRecentHint}</Txt>
        {reauth ? (
          <Card testID="delete-reauth">
            <Txt>{copy.deleteReauth}</Txt>
            <Btn label={copy.signInAgain} variant="secondary" onPress={() => { void auth.logout().then(() => auth.openAuth(copy.deleteReauth)); }} testID="delete-reauth-signin" />
          </Card>
        ) : null}
        <ErrorLine error={error} testID="delete-error" />
        <Btn label={copy.deleteSubmit} variant="danger" onPress={() => void submit()} loading={busy} testID="delete-submit" />
        <Btn label={copy.keepAccount} variant="ghost" onPress={() => { setPassword(''); setPanel('home'); }} testID="delete-cancel" />
      </Stack>
    );
  }

  const tf = twoFactorOf(user);
  const owned = ownedProductsOf(user);
  return (
    <Stack testID="account-home">
      <Card testID="account-identity">
        <Txt variant="heading" testID="account-name">{user.name}</Txt>
        <Txt variant="muted" testID="account-email">{user.email}</Txt>
      </Card>
      <Txt variant="label">{copy.signInMethods}</Txt>
      <Card testID="account-methods">
        <Row title={copy.methodMagicLink} subtitle={copy.methodMagicLinkSub} testID="account-method-link" />
        <Row title={copy.methodPassword} subtitle={copy.methodPasswordSub} testID="account-password"
          onPress={() => void run(async () => { const r = await client.account.requestPasswordSetup(); setInfo(r.message); })} />
        {providerHandoff?.providers.map(provider => (
          <Btn key={provider} label={provider === 'google' ? 'Link Google' : 'Link Apple'} variant="secondary"
            loading={busy} testID={`account-link-${provider}`} onPress={() => void run(async () => {
              const result = await linkProvider(client, providerHandoff, provider);
              if (result) setInfo(result.message);
            })} />
        ))}
        {tf ? <Row title={copy.security} subtitle={!tf.active ? copy.securityRowOff : tf.default_method === 'totp' ? copy.securityRowOnApp : copy.securityRowOnEmail}
          testID="account-security" onPress={() => { setStartAt('home'); setPanel('security'); }} /> : null}
      </Card>
      <Txt variant="label">{copy.purchases}</Txt>
      <Card testID="account-purchases">
        {owned.length ? owned.map((p) => <Row key={p.key} title={p.name} testID={`account-owned-${p.key}`} />) : <Txt variant="muted" testID="account-no-purchases">{copy.noPurchases}</Txt>}
        {onRestorePurchases ? <Btn label={copy.restorePurchases} variant="secondary" loading={busy}
          onPress={() => void run(async () => { const m = await onRestorePurchases(); if (m) setInfo(m); await auth.refreshUser(); })} testID="account-restore" /> : null}
      </Card>
      {info ? <Txt variant="info" testID="account-info">{info}</Txt> : null}
      <ErrorLine error={error} testID="account-error" />
      {children}
      <Btn label={copy.signOut} variant="secondary" onPress={() => void auth.logout()} testID="account-signout" />
      <Btn label={copy.deleteTitle} variant="ghost" onPress={() => setPanel('delete')} testID="account-delete-link" />
    </Stack>
  );
}
