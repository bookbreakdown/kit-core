import type { AuthClient, AuthUser } from '@libraryofages/auth';
import type { OfferBlock } from './content';

export interface StoreProduct {
  identifier: string;
  priceString: string;
}

export interface NativeStore {
  identify(apiKey: string, customerId: string): Promise<void>;
  product(sku: string): Promise<StoreProduct | null>;
  purchase(product: StoreProduct): Promise<'completed' | 'cancelled' | 'already-owned'>;
  restore(): Promise<void>;
}

export const STORE_UNLOCK_PATHS = {
  ethiopiancanon: '/api/ec/purchases/sync',
  aquinas: '/api/aq/purchases/sync',
} as const;

export type UnlockApp = keyof typeof STORE_UNLOCK_PATHS;
type StorePlatform = 'ios' | 'android';

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

export function storeKey(value: unknown, platform: StorePlatform): string | null {
  const key = object(object(object(value).data).revenuecat).public_sdk_key;
  const prefix = platform === 'ios' ? 'appl_' : 'goog_';
  return typeof key === 'string' && key.startsWith(prefix) && key.length > prefix.length ? key : null;
}

export function storeOffer(value: unknown, app: UnlockApp, platform: StorePlatform) {
  const { offer: raw, owned } = object(value);
  const offer = object(raw);
  if (offer.product_key !== `catalogue:${app}` || typeof offer.title !== 'string' || typeof offer.body !== 'string'
    || typeof owned !== 'boolean') throw new Error('The server did not return this app’s unlock offer.');
  const price = object(offer.price);
  const ids = object(offer.store_product_ids ?? price.store_product_ids);
  const sku = ids[platform === 'ios' ? 'app_store' : 'play'];
  const body = object(offer.copy_templates ?? price.templates).body;
  return {
    block: { ...offer, key: typeof offer.key === 'string' ? offer.key : offer.product_key } as OfferBlock,
    bodyTemplate: typeof body === 'string' ? body : null,
    owned,
    sku: typeof sku === 'string' && sku.trim() ? sku.trim() : null,
  };
}

export function billingCustomer(user: AuthUser | null): string | null {
  const id = user?.billing_customer_id;
  return typeof id === 'string' && id.trim() ? id : null;
}

export async function runStoreUnlock({ client, store, app, apiKey, sku, user, isCurrent }: {
  client: AuthClient;
  store: NativeStore;
  app: UnlockApp;
  apiKey: string;
  sku: string | null;
  user: AuthUser;
  isCurrent(): boolean;
}) {
  const changed = 'Your account changed. Sign in to the original account and use Restore purchases.';
  const customer = billingCustomer(user);
  if (!customer) throw new Error('Your account needs a billing identity before you can use the store.');
  const generation = client.session.generation();
  const token = await client.session.get();
  const check = () => {
    if (!isCurrent() || generation !== client.session.generation()) throw new Error(changed);
  };
  check();
  if (!token) throw new Error('Sign in to continue.');
  await store.identify(apiKey, customer);
  check();

  if (sku) {
    const product = await store.product(sku);
    check();
    if (!product || product.identifier !== sku) throw new Error('This unlock is currently unavailable in your store.');
    const outcome = await store.purchase(product);
    check();
    if (outcome === 'cancelled') return null;
    if (outcome === 'already-owned') {
      await store.restore();
      check();
    }
  } else {
    await store.restore();
    check();
  }

  // Pin the bearer to the account that initiated the store action. A new sign-in must never receive its reconciliation.
  return client.request(STORE_UNLOCK_PATHS[app], {
    method: 'POST', auth: 'none', headers: { Authorization: `Bearer ${token}` },
    body: sku ? { store_product_id: sku } : {},
    parse: (value) => {
      const { confirmed, message } = object(object(value).data);
      if (typeof confirmed !== 'boolean' || typeof message !== 'string') throw new Error('The server could not confirm this unlock. Try Restore purchases.');
      return { confirmed, message };
    },
  }).then(result => { check(); return result; });
}
