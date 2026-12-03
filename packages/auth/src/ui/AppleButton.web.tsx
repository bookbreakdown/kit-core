import { useAuthUi } from './context';
import { Btn } from './primitives';

const SRC = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';
type AppleSignIn = { authorization?: { id_token?: string }; user?: { name?: { firstName?: string; lastName?: string } } };
type AppleId = { auth: { init(o: Record<string, unknown>): void; signIn(): Promise<AppleSignIn> } };
let loading: Promise<AppleId> | null = null;

function loadAppleJs(): Promise<AppleId> {
  const w = window as unknown as { AppleID?: AppleId };
  if (w.AppleID?.auth) return Promise.resolve(w.AppleID);
  loading ??= new Promise<AppleId>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC; s.async = true;
    s.onload = () => (w.AppleID?.auth ? resolve(w.AppleID) : reject(new Error('Sign in with Apple did not load.')));
    s.onerror = () => { loading = null; reject(new Error('Sign in with Apple could not be reached.')); };
    document.head.appendChild(s);
  });
  return loading;
}

/** Web: Apple's JS SDK in a popup with this app's Services ID; the identity token goes to POST /api/auth/apple/token. */
export function AppleButton({ onToken, onError, busy }: { onToken(identityToken: string, name: string | null): void; onError(message: string): void; busy?: boolean }) {
  const { client, copy } = useAuthUi();
  const apple = client.config.providers.apple;
  if (!apple?.serviceId) return null;
  const press = () => {
    loadAppleJs().then(async (A) => {
      A.auth.init({ clientId: apple.serviceId, scope: 'name email',
        redirectURI: apple.redirectUri || new URL('/account', window.location.origin).href, usePopup: true });
      const r = await A.auth.signIn();
      const token = r.authorization?.id_token;
      if (!token) throw new Error('Apple did not send a sign-in.');
      const n = r.user?.name; const name = n ? [n.firstName, n.lastName].filter(Boolean).join(' ') : null;
      onToken(token, name || null);
    }).catch((e: unknown) => {
      const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'error' in e ? String((e as { error: unknown }).error) : String(e);
      if (!/popup_closed|cancel/i.test(m)) onError(m);
    });
  };
  return <Btn label={copy.continueWithApple} variant="secondary" onPress={press} loading={busy} testID="auth-apple" />;
}
