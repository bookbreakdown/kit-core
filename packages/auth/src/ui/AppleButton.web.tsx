import { useEffect, useState } from 'react';
import { useAuthUi } from './context';
import { Btn } from './primitives';

const SRC = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';
type AppleSignIn = { authorization?: { id_token?: string; state?: string }; user?: { name?: { firstName?: string; lastName?: string } } };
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
export function AppleButton({ onToken, onError, busy, nonce, state }: { onToken(identityToken: string, name: string | null): void; onError(message: string): void; busy?: boolean; nonce?: string; state?: string }) {
  const { client, copy } = useAuthUi();
  const apple = client.config.providers.apple;
  const [ready, setReady] = useState<AppleId | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    if (apple?.serviceId) void loadAppleJs().then((sdk) => { if (live) setReady(sdk); }, () => {});
    return () => { live = false; };
  }, [apple?.serviceId, retry]);
  if (!apple?.serviceId) return null;
  const press = () => {
    if (!ready) {
      setRetry((n) => n + 1);
      onError('Sign in with Apple is loading. Please try again.');
      return;
    }
    const signIn = async () => {
      ready.auth.init({ clientId: apple.serviceId, scope: 'name email',
        redirectURI: apple.redirectUri || new URL('/account', window.location.origin).href, usePopup: true,
        ...(nonce ? { nonce } : {}), ...(state ? { state } : {}) });
      const r = await ready.auth.signIn();
      if (state && r.authorization?.state !== state) throw new Error('Apple sign-in could not be verified. Please try again.');
      const token = r.authorization?.id_token;
      if (!token) throw new Error('Apple did not send a sign-in.');
      const n = r.user?.name; const name = n ? [n.firstName, n.lastName].filter(Boolean).join(' ') : null;
      onToken(token, name || null);
    };
    void signIn().catch((e: unknown) => {
      const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'error' in e ? String((e as { error: unknown }).error) : String(e);
      if (!/popup_closed|cancel/i.test(m)) onError(m);
    });
  };
  return (
    <Btn label={copy.continueWithApple} variant="apple" onPress={press} loading={busy} testID="auth-apple" leading={
    <svg width="16" height="18" viewBox="6 9 18 22" aria-hidden="true" focusable="false">
      {/* White medium mark from Apple Design Resources, with its original artwork bounds. */}
      <path fill="#fff" d="M15.7099491,14.8846154 C16.5675461,14.8846154 17.642562,14.3048315 18.28274,13.5317864 C18.8625238,12.8312142 19.2852829,11.852829 19.2852829,10.8744437 C19.2852829,10.7415766 19.2732041,10.6087095 19.2490464,10.5 C18.2948188,10.5362365 17.1473299,11.140178 16.4588366,11.9494596 C15.9152893,12.56548 15.4200572,13.5317864 15.4200572,14.5222505 C15.4200572,14.6671964 15.4442149,14.8121424 15.4562937,14.8604577 C15.5166879,14.8725366 15.6133185,14.8846154 15.7099491,14.8846154 Z M12.6902416,29.5 C13.8618881,29.5 14.3812778,28.714876 15.8428163,28.714876 C17.3285124,28.714876 17.6546408,29.4758423 18.9591545,29.4758423 C20.2395105,29.4758423 21.0971074,28.292117 21.9063891,27.1325493 C22.8123013,25.8038779 23.1867451,24.4993643 23.2109027,24.4389701 C23.1263509,24.4148125 20.6743484,23.4122695 20.6743484,20.5979021 C20.6743484,18.1579784 22.6069612,17.0588048 22.7156707,16.974253 C21.4353147,15.1382708 19.490623,15.0899555 18.9591545,15.0899555 C17.5217737,15.0899555 16.3501271,15.9596313 15.6133185,15.9596313 C14.8161157,15.9596313 13.7652575,15.1382708 12.521138,15.1382708 C10.1536872,15.1382708 7.75,17.0950413 7.75,20.7911634 C7.75,23.0861411 8.64383344,25.513986 9.74300699,27.0842339 C10.6851558,28.4129053 11.5065162,29.5 12.6902416,29.5 Z" />
    </svg>
    } />
  );
}
