import { act, fireEventAsync, renderAsync, waitFor } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { parseVerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, memoryKv } from './helpers';

/** Where a sign-in on the website leads back to: used once, and forgotten when the person does something else first. */
jest.setTimeout(20000);
const DIR = '../../../../apps/cte/verticals/ethiopiancanon';
const EC = parseVerticalConfig({ ...require(`${DIR}/vertical.json`), theme: require(`${DIR}/theme.json`) });
const KEY = 'ethiopiancanon:reader-return';
const CHECKOUT = '/upgrade?source=content&return=%2Fread%2Fbk_exodus%2Fed_v2-brenton&intent=listen&checkout=1';
const g = globalThis as Record<string, any>;
const store = new Map<string, string>();
const replace = jest.fn();
const none = { addEventListener: () => {}, removeEventListener: () => {} };
const real = { sessionStorage: g.sessionStorage, location: g.location, document: g.document, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener };
beforeAll(() => {
  const all = { sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
    location: { origin: 'https://site.test', pathname: '/account', search: '', replace, assign: jest.fn() }, document: { ...none, visibilityState: 'visible' }, ...none };
  for (const [k, value] of Object.entries(all)) Object.defineProperty(g, k, { value, configurable: true, writable: true });
});
afterAll(() => { for (const [k, value] of Object.entries(real)) Object.defineProperty(g, k, { value, configurable: true, writable: true }); });
beforeEach(() => { store.clear(); replace.mockClear(); });

let n = 0;
async function boot(entry: string, session: string | null = null) {
  const history = memoryHistory(entry);
  const host: ShellHost = { platform: 'web', appVersion: '1.0', kv: memoryKv(), history, engineFactory: () => new FakeEngine(), hostComponent: FakeHost,
    fetch: fixtureFetch({ ...EC_ANSWERS, '/api/user': { data: { id: 42, name: 'R', email: 'r@example.test' } } }),
    session: { get: async () => session, set: async () => {}, clear: async () => {} },
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `web-return-${++n}`) };
  return { view: await renderAsync(<ShellApp config={EC} host={host} />), history };
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 300)); });

test('a guest who signs in straight away goes on to checkout, once', async () => {
  store.set(KEY, CHECKOUT);
  const guest = await boot('/account');
  await settle();
  expect(store.get(KEY)).toBe(CHECKOUT); // looking at the sign-in page keeps it
  await guest.view.unmountAsync();
  const a = await boot('/account', 'token'); // the page as it is once signed in
  await waitFor(() => expect(replace).toHaveBeenCalledWith(CHECKOUT));
  expect(store.has(KEY)).toBe(false);
  await a.view.unmountAsync();
});

test('closing the sign-in panel forgets the checkout', async () => {
  store.set(KEY, CHECKOUT);
  const { view } = await boot('/account');
  await fireEventAsync.press(await view.findByTestId('shell-signin-close'));
  await settle();
  expect(store.has(KEY)).toBe(false);
  await view.unmountAsync();
});

test('going to another page forgets the checkout, in the app or by loading a page', async () => {
  store.set(KEY, CHECKOUT);
  const a = await boot('/account');
  await settle();
  await act(async () => { a.history.push('/library'); });
  await settle();
  expect(store.has(KEY)).toBe(false);
  await a.view.unmountAsync();
  store.set(KEY, CHECKOUT);
  const b = await boot('/library');
  await settle();
  expect(store.has(KEY)).toBe(false);
  await b.view.unmountAsync();
});

test('the sign-in link and password pages are part of signing in: they keep it', async () => {
  for (const path of ['/auth/magic-link/abcdefgh12345678', '/auth/setup-password/abcdefgh12345678?email=r%40example.test']) {
    store.set(KEY, CHECKOUT);
    const { view } = await boot(path);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(view.queryByTestId('shell-screen-magic-link') ?? view.queryByTestId('shell-screen-password-setup')).toBeTruthy();
    expect(store.get(KEY)).toBe(CHECKOUT);
    await view.unmountAsync();
  }
});
