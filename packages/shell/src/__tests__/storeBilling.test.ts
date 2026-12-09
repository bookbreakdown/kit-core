import { createAuthClient, guardedSession, type AuthUser } from '@libraryofages/auth';
import { authConfig, verticalFromFiles } from '../config';
import { runStoreUnlock, storeKey, storeOffer, type NativeStore, type UnlockApp } from '../storeBilling';
import EC from '../../../../apps/cte/verticals/ethiopiancanon/vertical.json';
import THEME from '../../../../apps/cte/verticals/ethiopiancanon/theme.json';

const ALICE: AuthUser = { id: 1, name: 'Alice', email: 'alice@example.test', billing_customer_id: 'billing-alice' };
const matrix = [
  ['ethiopiancanon', 'ios', '/api/ec/purchases/sync'],
  ['ethiopiancanon', 'android', '/api/ec/purchases/sync'],
  ['aquinas', 'ios', '/api/aq/purchases/sync'],
  ['aquinas', 'android', '/api/aq/purchases/sync'],
] as const;

function fixture(app: UnlockApp = 'ethiopiancanon') {
  const events: string[] = [];
  const requests: { url: string; init?: RequestInit }[] = [];
  let token: string | null = 'alice-token';
  const session = guardedSession({
    get: async () => token,
    set: async next => { token = next; },
    clear: async () => { token = null; },
  });
  const client = createAuthClient({
    config: authConfig(verticalFromFiles({ ...EC, key: app, content: { apiBase: 'https://billing-fixture.test' } }, THEME)), session,
    fetch: async (url, init) => {
      requests.push({ url: String(url), init });
      events.push('reconcile');
      return new Response(JSON.stringify({ data: { confirmed: true, message: 'Fixture unlock active.' } }));
    },
  });
  const store: NativeStore = {
    identify: async (key, id) => { events.push(`identify:${key}:${id}`); },
    product: async identifier => { events.push(`find:${identifier}`); return { identifier, priceString: '$9.99' }; },
    purchase: async product => { events.push(`buy:${product.identifier}`); return 'completed'; },
    restore: async () => { events.push('restore'); },
  };
  return { client, session, store, events, requests };
}

test.each(matrix)('%s %s uses its own store product, signed-in UUID and reconciliation route', async (app, platform, path) => {
  const price = { store_product_ids: { play: `${app}-play`, app_store: `${app}-apple` } };
  const raw = { product_key: `catalogue:${app}`, title: 'Unlock', body: 'One purchase', ...(app === 'aquinas' ? price : { price }) };
  const { sku } = storeOffer({ offer: raw, owned: false }, app, platform);
  expect(sku).toBe(`${app}-${platform === 'ios' ? 'apple' : 'play'}`);
  const apiKey = platform === 'ios' ? 'appl_fixture' : 'goog_fixture';
  expect(storeKey({ data: { revenuecat: { public_sdk_key: apiKey } } }, platform)).toBe(apiKey);
  expect(storeKey({ data: { revenuecat: { public_sdk_key: apiKey } } }, platform === 'ios' ? 'android' : 'ios')).toBeNull();

  const { client, store, events, requests } = fixture(app);
  const args = { client, store, app, apiKey, user: ALICE, isCurrent: () => true };
  await expect(runStoreUnlock({ ...args, sku })).resolves.toEqual({ confirmed: true, message: 'Fixture unlock active.' });
  await expect(runStoreUnlock({ ...args, sku: null })).resolves.toMatchObject({ confirmed: true });
  expect(events).toEqual([`identify:${apiKey}:billing-alice`, `find:${sku}`, `buy:${sku}`, 'reconcile',
    `identify:${apiKey}:billing-alice`, 'restore', 'reconcile']);
  expect(requests.map(({ url, init }) => ({
    path: new URL(url).pathname, method: init?.method, app: (init?.headers as Record<string, string>)['X-App'],
    token: (init?.headers as Record<string, string>).Authorization, body: JSON.parse(String(init?.body)),
  }))).toEqual([
    { path, method: 'POST', app, token: 'Bearer alice-token', body: { store_product_id: sku } },
    { path, method: 'POST', app, token: 'Bearer alice-token', body: {} },
  ]);
});

test('cannot substitute an Android SKU for a missing iOS product or accept another app offer', () => {
  const offer = { product_key: 'catalogue:aquinas', title: 'Unlock', body: 'One purchase', store_product_ids: { play: 'aq-play' } };
  expect(storeOffer({ offer, owned: false }, 'aquinas', 'ios').sku).toBeNull();
  expect(() => storeOffer({ offer, owned: false }, 'ethiopiancanon', 'ios')).toThrow(/this app/);
});

test('an account change during product lookup prevents the SDK purchase and server write', async () => {
  const { client, session, store, events, requests } = fixture();
  store.product = async identifier => {
    await session.set('bob-token');
    return { identifier, priceString: '$9.99' };
  };
  await expect(runStoreUnlock({ client, store, app: 'ethiopiancanon', apiKey: 'goog_fixture', sku: 'fixture',
    user: ALICE, isCurrent: () => true })).rejects.toThrow(/account changed/);
  expect(events).toEqual(['identify:goog_fixture:billing-alice']);
  expect(requests).toEqual([]);
});

test('an account change while the store sheet is open prevents server confirmation for the new account', async () => {
  const { client, session, store, requests } = fixture();
  store.purchase = async () => { await session.set('bob-token'); return 'completed'; };
  await expect(runStoreUnlock({ client, store, app: 'ethiopiancanon', apiKey: 'goog_fixture', sku: 'fixture',
    user: ALICE, isCurrent: () => true })).rejects.toThrow(/account changed/);
  expect(requests).toHaveLength(0);
});

test('cancellation, missing session and a different SKU never send a reconciliation', async () => {
  const { client, session, store, requests } = fixture();
  const args = { client, store, app: 'aquinas' as const, apiKey: 'appl_fixture', sku: 'fixture', user: ALICE, isCurrent: () => true };
  store.purchase = async () => 'cancelled';
  await expect(runStoreUnlock(args)).resolves.toBeNull();
  store.product = async () => ({ identifier: 'another-app', priceString: '$9.99' });
  await expect(runStoreUnlock(args)).rejects.toThrow(/unavailable/);
  await session.clear();
  await expect(runStoreUnlock({ ...args, sku: null })).rejects.toThrow(/Sign in/);
  expect(requests).toHaveLength(0);
});
