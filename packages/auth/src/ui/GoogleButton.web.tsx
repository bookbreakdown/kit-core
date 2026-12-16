import { useEffect, useRef } from 'react';
import { useAuthUi } from './context';

const SRC = 'https://accounts.google.com/gsi/client';
type Gis = { accounts: { id: { initialize(o: Record<string, unknown>): void; renderButton(el: HTMLElement, o: Record<string, unknown>): void } } };
let loading: Promise<Gis> | null = null;

/** Google Identity Services, loaded once per page. Exported for tests. */
export function loadGis(): Promise<Gis> {
  const w = window as unknown as { google?: Gis };
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  loading ??= new Promise<Gis>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC; s.async = true; s.defer = true;
    s.onload = () => (w.google?.accounts?.id ? resolve(w.google) : reject(new Error('Google sign-in did not load.')));
    s.onerror = () => { loading = null; reject(new Error('Google sign-in could not be reached.')); };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Web: Google's own button (Google Identity Services), never the native SDK, so it does not throw on the web.
 * GIS hands back an ID token for this app's web client id, which POST /api/auth/google/token verifies.
 */
export function GoogleButton({ onToken, onError, nonce }: { onToken(idToken: string): void; onError(message: string): void; busy?: boolean; nonce?: string }) {
  const { client } = useAuthUi();
  const clientId = client.config.providers.google?.webClientId ?? '';
  const host = useRef<HTMLDivElement | null>(null);
  const cb = useRef({ onToken, onError }); cb.current = { onToken, onError };
  useEffect(() => {
    if (!clientId) return;
    let live = true;
    let resize: ResizeObserver | undefined;
    loadGis().then((g) => {
      if (!live || !host.current) return;
      const target = host.current;
      g.accounts.id.initialize({ client_id: clientId, ux_mode: 'popup', auto_select: false, ...(nonce ? { nonce } : {}),
        callback: (r: { credential?: string }) => (r.credential ? cb.current.onToken(r.credential) : cb.current.onError('Google did not send a sign-in.')) });
      let renderedWidth = 0;
      const render = () => {
        const width = Math.min(400, Math.floor(target.getBoundingClientRect().width));
        if (!live || !width || width === renderedWidth) return;
        renderedWidth = width;
        target.replaceChildren();
        g.accounts.id.renderButton(target, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', width, logo_alignment: 'center' });
      };
      render();
      if (typeof ResizeObserver !== 'undefined') {
        resize = new ResizeObserver(render);
        resize.observe(target);
      }
    }).catch((e: Error) => cb.current.onError(e.message));
    return () => { live = false; resize?.disconnect(); };
  }, [clientId, nonce]);
  return <div ref={host} data-testid="auth-google" style={{ minHeight: 40, width: '100%', display: 'flex', justifyContent: 'center' }} />;
}
