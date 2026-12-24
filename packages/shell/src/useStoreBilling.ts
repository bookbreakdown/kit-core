import { useEffect, useRef, useState } from 'react';
import type { AuthActions, AuthClient, AuthState } from '@libraryofages/auth';
import type { OfferBlock } from './content';
import { billingCustomer, runStoreUnlock, storeKey, storeOffer, STORE_UNLOCK_PATHS, type NativeStore, type UnlockApp } from './storeBilling';

export function useStoreBilling(client: AuthClient, auth: AuthState & AuthActions, appKey: string,
  platform: 'web' | 'ios' | 'android', store: NativeStore | undefined, owned?: string, returns = 0) {
  const app = Object.prototype.hasOwnProperty.call(STORE_UNLOCK_PATHS, appKey) ? appKey as UnlockApp : null;
  const user = auth.status === 'signed-in' ? auth.user : null;
  const owner = user ? `${user.id}:${billingCustomer(user)}:${client.session.generation()}` : auth.status;
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const [key, setKey] = useState<string | null>(null);
  // The store setup belongs to the app, not to an account: its failure outlives a sign-in, or nothing would say why Buy is missing.
  const [setupError, setSetupError] = useState<string | null>(null);
  const [offer, setOffer] = useState<{ owner: string; value: ReturnType<typeof storeOffer> } | null>(null);
  const [notice, setNotice] = useState<{ owner: string; text: string; error?: boolean } | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!store || !app || platform === 'web' || key) return;
    const controller = new AbortController();
    setSetupError(null);
    client.request('/api/app/config', { auth: 'none', signal: controller.signal, parse: value => storeKey(value, platform) })
      .then(result => { if (!controller.signal.aborted) setKey(result); })
      .catch(error => { if (!controller.signal.aborted) setSetupError(error.message); });
    return () => controller.abort();
  }, [client, store, platform, app, key, retry]);

  useEffect(() => {
    if (!key || !app || platform === 'web' || auth.status === 'restoring') return;
    const controller = new AbortController();
    client.request('/api/v1/content/offer', { signal: controller.signal, parse: value => storeOffer(value, app, platform) })
      .then(value => { if (!controller.signal.aborted) setOffer({ owner, value }); })
      .catch(error => { if (!controller.signal.aborted) setNotice({ owner, text: error.message, error: true }); });
    return () => controller.abort();
  }, [client, key, platform, app, auth.status, owner, owned, revision, retry]);

  const [quote, setQuote] = useState<{ owner: string; sku: string; price: string } | null>(null);
  const customer = billingCustomer(user);
  const productId = offer?.owner === owner ? offer.value.sku : null;
  useEffect(() => {
    if (app !== 'aquinas' || !store || !key || !customer || !productId) return;
    let live = true;
    void store.identify(key, customer).then(async () => {
      if (!live) return;
      const product = await store.product(productId);
      if (live && product?.identifier === productId && product.priceString)
        setQuote({ owner, sku: productId, price: product.priceString });
    }).catch(() => { if (live) setQuote(null); }); // Checkout still shows the authoritative store price.
    return () => { live = false; };
  }, [app, store, key, customer, productId, owner, retry]);

  const currentOffer = offer?.owner === owner ? offer.value : null;
  const currentNotice = notice?.owner === owner ? notice : setupError && !key ? { owner, text: setupError, error: true } : null;
  const retrySetup = currentNotice?.error && !currentOffer ? () => { setNotice(null); setRetry(value => value + 1); } : null;
  // Signing in, or coming back to the app, tries again by itself.
  const retryRef = useRef(retrySetup);
  retryRef.current = retrySetup;
  const signedIn = auth.status === 'signed-in';
  useEffect(() => { retryRef.current?.(); }, [signedIn, returns]);

  if (!store || !app || platform === 'web') return null;
  const sku = currentOffer?.sku;

  async function run(action: 'buy' | 'restore') {
    if (!store || !key || !app || !user || running.current || (action === 'buy' && (!sku || currentOffer?.owned))) return;
    running.current = true;
    setBusy(true);
    setNotice(null);
    try {
      if (action === 'buy') {
        // Ask again before any money moves: it may have been bought on the website since this offer was read.
        const now = await client.request('/api/v1/content/offer', { parse: value => storeOffer(value, app, platform as 'ios' | 'android') });
        if (ownerRef.current !== owner) return;
        if (now.owned) {
          setOffer({ owner, value: now });
          setRevision(value => value + 1);
          setNotice({ owner, text: 'Everything is already unlocked on this account.' });
          await auth.refreshUser();
          return;
        }
      }
      const result = await runStoreUnlock({ client, store, app, apiKey: key, sku: action === 'buy' ? sku! : null, user,
        isCurrent: () => ownerRef.current === owner,
      });
      if (!result) return;
      if (result.confirmed) {
        setOffer(current => current?.owner === owner
          ? { owner, value: { ...current.value, owned: true } } : current);
      }
      setRevision(value => value + 1);
      setNotice({ owner, text: !result.confirmed && action === 'buy'
        ? `${result.message} Try Restore purchases shortly.` : result.message });
      await auth.refreshUser();
    } catch (error) {
      if (ownerRef.current === owner) {
        const message = (error as { message?: string })?.message || 'The store could not complete the request.';
        setNotice({ owner, text: message, error: true });
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const displayOffer: OfferBlock | null = currentOffer ? {
    ...currentOffer.block,
    ...(app === 'aquinas' ? { price_label: quote?.owner === owner && quote.sku === sku ? quote.price : null } : {}),
    body: currentOffer.bodyTemplate?.replace(/\{price\}/g, 'the price shown in your store') ?? currentOffer.block.body,
  } : null;

  return {
    buy: key && sku && !currentOffer?.owned ? () => run('buy') : null,
    restore: key ? () => run('restore') : null,
    retry: retrySetup,
    offer: displayOffer,
    buyLabel: platform === 'ios' ? 'Buy with the App Store' : 'Buy with Google Play',
    owned: currentOffer?.owned ?? false,
    busy, notice: currentNotice, revision,
  };
}

export type StoreBilling = NonNullable<ReturnType<typeof useStoreBilling>>;
