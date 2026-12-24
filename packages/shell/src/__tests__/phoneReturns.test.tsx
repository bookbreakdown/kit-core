import { act, fireEventAsync, renderAsync, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { parseVerticalConfig, type VerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { AQ_ANSWERS, EC_ANSWERS, FakeEngine, FakeHost, hostApi, memoryKv } from './helpers';

/** What the phone app must notice when the reader comes back to it: a purchase made elsewhere, and a server that answers again. */
const vertical = (name: string) => parseVerticalConfig({ ...require(`../../../../apps/cte/verticals/${name}/vertical.json`), theme: require(`../../../../apps/cte/verticals/${name}/theme.json`) });
const EC = vertical('ethiopiancanon');
const AQ = vertical('aquinas');
const API = '/api/v1/content';
const USER = { id: 7, name: 'Jo', email: 'jo@example.test', billing_customer_id: 'billing-jo' };
const OFFER = { 'ec-unlock': { key: 'ec-unlock', title: 'Unlock the full listening', body: 'One purchase.', cta: 'Unlock', dismiss: 'Not now', product_key: 'catalogue:ethiopiancanon' } };

/** Exodus, locked until the account owns the unlock. */
function exodus(owned: boolean): Record<string, unknown> {
  const tree = JSON.parse(JSON.stringify(require('./fixtures/ec-toc.json')));
  const walk = (n: { listen?: { state: string }; children?: never[] }) => {
    if (owned && n.listen?.state === 'locked') n.listen = { state: 'entitled' };
    n.children?.forEach(walk);
  };
  walk(tree.root);
  const base = `${API}/works/bk_exodus/editions/ed_v2-brenton`;
  return {
    [`${API}/toc`]: tree, [`${API}/listening?mode=summary_then_book`]: { items: [] },
    [`${base}/audio`]: { offers: owned ? [] : OFFER, playlist: { id: 'ed_v2-brenton', title: 'Exodus', finishTrackIndex: null,
      tracks: Array.from({ length: 40 }, (_, i) => ({ id: `ed_v2-brenton:${i + 1}`, index: i, title: `Exodus ${i + 1}`, source: { kind: 'url', url: `cdn://exodus/${i + 1}.mp3` },
        durationSeconds: 100, backMatter: false, access: owned ? { state: 'free' } : { state: 'locked', offerKey: 'ec-unlock' } })) } },
    [`${base}/document`]: { access: { state: 'free' }, offers: [], document: { title: 'Exodus', finishChapterIndex: null, revisionId: 'rev:exodus',
      chapters: Array.from({ length: 40 }, (_, i) => ({ index: i, title: `Chapter ${i + 1}`, markdown: `### {#${i + 1}}Chapter ${i + 1}\n\n{v:${i + 1}:1}Verse one.`, wordCount: 3,
        blocks: [{ markdown: `### {#${i + 1}}Chapter ${i + 1}`, path: `${i + 1}` }, { markdown: `{v:${i + 1}:1}Verse one.`, path: `${i + 1}:1` }] })) } },
  };
}

/** The free summary of Genesis: three paragraphs, addressed as summaries are. */
const SUMMARY = { [`${API}/works/bk_genesis/editions/ed_v1-summary/document`]: { access: { state: 'free' }, offers: [], document: { title: 'Genesis', finishChapterIndex: null, revisionId: 'rev:summary',
  chapters: [{ index: 0, title: 'Summary', wordCount: 4, markdown: '### {#1}Summary\n\n{#p1}First.\n\n{#p2}Second.',
    blocks: [{ markdown: '### {#1}Summary', path: '1' }, { markdown: '{#p1}First.', path: 'p1' }, { markdown: '{#p2}Second.', path: 'p2' }] }] } } };

const SUMMARY_FILE = JSON.stringify(Object.values(SUMMARY)[0]);

type Server = { owned: boolean; configFails: number; offerFails: number; token: string | null; away: boolean; fileFails: boolean; userAfterMs: number };
let screen: Array<(state: string) => void> = [];
let seq = 0;
beforeEach(() => {
  hostApi.onMessage = null; hostApi.sent = []; hostApi.html = ''; screen = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, handler: (state: string) => void) => {
    screen.push(handler);
    return { remove: () => { screen = screen.filter((h) => h !== handler); } };
  }) as never);
});
afterEach(() => { jest.restoreAllMocks(); });
const settle = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const leaveAndReturn = async (meanwhile = () => {}) => {
  await act(async () => { screen.forEach((h) => h('background')); });
  meanwhile();
  await act(async () => { screen.forEach((h) => h('active')); });
  await settle(120);
};

async function boot(config: VerticalConfig, given: Partial<Server> = {}, entry = '/account', kv = memoryKv()) {
  const server: Server = { owned: false, configFails: 0, offerFails: 0, token: 'tok', away: false, fileFails: false, userAfterMs: 0, ...given };
  const calls: string[] = [];
  const online = new Set<(state: { online: boolean; type: string }) => void>();
  const engine = new FakeEngine();
  const history = memoryHistory(entry);
  const store = {
    identify: jest.fn(async () => {}), product: jest.fn(async (sku: string) => ({ identifier: sku, priceString: '$9.99' })),
    purchase: jest.fn(async () => 'completed' as const), restore: jest.fn(async () => {}),
  };
  const answer = (body: unknown, status = 200) => ({ ok: status < 300, status, text: async () => JSON.stringify(body), json: async () => body });
  const fetcher = (async (url: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, '');
    calls.push(`${init.method ?? 'GET'} ${path}`);
    if (server.away) throw new TypeError('Network request failed');
    const owned = server.owned && !!init.headers?.Authorization;
    if (path === `${API}/works/bk_genesis/editions/ed_v1-summary/manifest`) return answer({ manifest: { id: 'ed_v1-summary', title: 'Genesis', contentRevision: 'rev:summary',
      content: { url: server.fileFails ? 'https://files.test/gone' : 'https://files.test/summary', byteSize: SUMMARY_FILE.length, sha256: null, wordCount: 4 }, cover: null, voices: [], gated: false, offlineValidUntil: null } });
    if (path === '/api/app/config') {
      if (server.configFails-- > 0) throw new TypeError('Network request failed');
      return answer({ data: { revenuecat: { public_sdk_key: 'goog_fixture' }, business: { modules: { progress_sync: true } } } });
    }
    if (path === '/api/user' && server.userAfterMs) await new Promise((r) => setTimeout(r, server.userAfterMs));
    if (path === '/api/user') return init.headers?.Authorization ? answer({ data: { ...USER, entitlement: {
      offline_valid_until: new Date().toISOString(), owned_products: owned ? [{ key: `catalogue:${config.key}` }] : [], catalogue_unlocked: { [config.key]: owned } } } })
      : answer({ message: 'Unauthenticated.' }, 401);
    if (path === '/api/login') return answer({ totp_required: false, token: 'tok', user: USER });
    if (path === `${API}/offer`) {
      if (server.offerFails-- > 0) throw new TypeError('Network request failed');
      return answer({ owned, offer: { product_key: `catalogue:${config.key}`, title: 'Unlock your library', body: 'One purchase', store_product_ids: { play: 'fixture-unlock' } } });
    }
    if (path.endsWith('/purchases/sync')) { server.owned = true; return answer({ data: { confirmed: true, message: 'Your unlock is active.' } }); }
    if (path.startsWith('/api/sync/progress')) return answer({ data: { records: init.method === 'PUT' ? JSON.parse(init.body!).records : [], rejected: [], cursor: 'c' } });
    const answers: Record<string, unknown> = config.key === 'aquinas' ? AQ_ANSWERS : { ...EC_ANSWERS, ...exodus(owned), ...SUMMARY };
    return path in answers ? answer(answers[path]) : answer({ message: 'Not found.' }, 404);
  }) as unknown as typeof fetch;
  const host: ShellHost = {
    platform: 'android', appVersion: '1', kv, history, engineFactory: () => engine, hostComponent: FakeHost, nativeStore: store, fetch: fetcher, launchUrl: async () => null,
    session: { get: async () => server.token, set: async (t) => { server.token = t; }, clear: async () => { server.token = null; } },
    connectivity: { current: async () => ({ online: true, type: 'wifi' }), subscribe: (l: never) => { online.add(l); return () => online.delete(l); } } as never,
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `phone-returns-${++seq}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  await settle(120);
  return { view, server, calls, engine, history, store, kv, online };
}

describe('an unlock bought on the website while the phone app was in the background (ACC-2)', () => {
  test('Listen plays the locked book; the app does not ask to buy again', async () => {
    const b = await boot(EC, {}, '/read/bk_exodus/ed_v2-brenton?at=1');
    await leaveAndReturn(() => { b.server.owned = true; });
    await fireEventAsync.press(b.view.getByTestId('reader-app-bar-listen'));
    await waitFor(() => expect(b.engine.st.playing).toBe(true));
    expect(b.view.queryByTestId('shell-offer-full-screen')).toBeNull();
    await b.view.unmountAsync();
  });

  test.each([['the Ethiopian Bible', EC], ['Learn Thomas Aquinas', AQ]] as const)('Account in %s stops offering it', async (_name, config) => {
    const b = await boot(config);
    expect(b.view.getByTestId('shell-store-buy')).toBeTruthy();
    await leaveAndReturn(() => { b.server.owned = true; });
    await waitFor(() => expect(b.view.queryByTestId('shell-store-buy')).toBeNull());
    await b.view.unmountAsync();
  });

  test('Buy asks the server first and never opens the store for an account that owns it', async () => {
    const b = await boot(EC);
    b.server.owned = true;
    await fireEventAsync.press(b.view.getByTestId('shell-store-buy'));
    await settle();
    expect(b.store.purchase).not.toHaveBeenCalled();
    await waitFor(() => expect(b.view.getByTestId('shell-store-message')).toHaveTextContent(/already unlocked/i));
    expect(b.view.queryByTestId('shell-store-buy')).toBeNull();
    await b.view.unmountAsync();
  });

  test('coming back with nothing new reloads none of the content', async () => {
    const b = await boot(EC);
    const before = b.calls.filter((c) => c.endsWith('/toc')).length;
    await leaveAndReturn();
    expect(b.calls.filter((c) => c.endsWith('/toc'))).toHaveLength(before);
    await b.view.unmountAsync();
  });
});

const signIn = async ({ view }: Awaited<ReturnType<typeof boot>>) => {
  await fireEventAsync.changeText(view.getByTestId('auth-start-email'), USER.email);
  await fireEventAsync.press(view.getByTestId('auth-continue-email'));
  if (view.queryByTestId('auth-use-password')) await fireEventAsync.press(view.getByTestId('auth-use-password'));
  await fireEventAsync.changeText(view.getByTestId('auth-password'), 'Correct-horse1');
  await fireEventAsync.press(view.getByTestId('auth-submit'));
  await waitFor(() => expect(view.getByTestId('account-signout')).toBeTruthy());
  await settle(120);
};

describe('one failed store setup request at launch (MED-13)', () => {
  test.each([['the Ethiopian Bible', EC], ['Learn Thomas Aquinas', AQ]] as const)('signing in to %s still leads to Buy and Restore', async (_name, config) => {
    const b = await boot(config, { token: null, configFails: 9 });
    expect(b.view.queryByTestId('shell-store-restore')).toBeNull();
    expect(b.view.getByText('Retry store setup')).toBeTruthy();
    await signIn(b);
    // Still failing: the way to try again must not vanish with the sign-in.
    expect(b.view.getByText('Retry store setup')).toBeTruthy();
    b.server.configFails = 0;
    await fireEventAsync.press(b.view.getByText('Retry store setup'));
    await waitFor(() => expect(b.view.getByTestId('shell-store-buy')).toBeTruthy());
    expect(b.view.getByTestId('shell-store-restore')).toBeTruthy();
    expect(b.view.queryByTestId('shell-store-message')).toBeNull();
    await b.view.unmountAsync();
  });

  test('signing in tries the setup again by itself', async () => {
    const b = await boot(EC, { token: null, configFails: 2 }); // the store setup and the sync switch both ask
    await signIn(b);
    await waitFor(() => expect(b.view.getByTestId('shell-store-buy')).toBeTruthy());
    expect(b.view.getByTestId('shell-store-restore')).toBeTruthy();
    await b.view.unmountAsync();
  });

  test.each([['setup', { configFails: 9 }], ['offer', { offerFails: 9 }]])('coming back to the app tries a failed %s request again', async (_what, given) => {
    const b = await boot(EC, given);
    expect(b.view.queryByTestId('shell-store-buy')).toBeNull();
    await leaveAndReturn(() => { b.server.configFails = 0; b.server.offerFails = 0; });
    await waitFor(() => expect(b.view.getByTestId('shell-store-buy')).toBeTruthy());
    expect(b.view.queryByText('Retry store setup')).toBeNull();
    await b.view.unmountAsync();
  });
});

type Booted = Awaited<ReturnType<typeof boot>>;
const BOOK = '/read/bk_genesis/ed_v1-brenton';
/** Opens Genesis from the app and turns to verse 1:20. */
async function readTo120(b: Booted) {
  hostApi.onMessage = null; hostApi.sent = [];
  act(() => { b.history.push(BOOK); });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  act(() => { hostApi.onMessage!({ type: 'ready' }); });
  await settle();
  act(() => { hostApi.onMessage!({ type: 'page', page: 0, count: 9, offsetPct: 0, anchor: '1:1' }); });
  act(() => { hostApi.onMessage!({ type: 'page', page: 5, count: 9, offsetPct: 60, anchor: '1:20', user: true }); });
  await settle();
  act(() => { b.history.back(); });
  await settle();
}
const accountStore = (b: Booted) => b.kv.map.get('sync:progress-sync:v1:7') ?? '';
const sent = (b: Booted) => b.calls.filter((c) => c === 'PUT /api/sync/progress').length;

describe('one failed setup request at launch must not cost a signed-in reader the place (ACC-3)', () => {
  test('the place read meanwhile is kept for the account, and sent once the connection is back', async () => {
    const b = await boot(EC, { configFails: 9 });
    await readTo120(b);
    expect(accountStore(b)).toContain('1:20');
    expect(sent(b)).toBe(0);
    b.server.configFails = 0;
    await act(async () => { b.online.forEach((l) => l({ online: false, type: 'none' })); b.online.forEach((l) => l({ online: true, type: 'wifi' })); });
    await waitFor(() => expect(sent(b)).toBeGreaterThan(0));
    await b.view.unmountAsync();
  });

  test('coming back to the app asks again too', async () => {
    const b = await boot(EC, { configFails: 9 });
    await readTo120(b);
    await leaveAndReturn(() => { b.server.configFails = 0; });
    await waitFor(() => expect(sent(b)).toBeGreaterThan(0));
    await b.view.unmountAsync();
  });
});

describe('places from before signing in (ACC-4)', () => {
  test('a place read as a guest joins the account at sign-in, and is still there for the guest until then', async () => {
    const b = await boot(EC, { token: null });
    await readTo120(b);
    await b.view.unmountAsync();
    const guest = await boot(EC, { token: null }, '/account', b.kv);
    hostApi.onMessage = null; hostApi.sent = [];
    act(() => { guest.history.push(BOOK); });
    await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
    act(() => { hostApi.onMessage!({ type: 'ready' }); });
    await waitFor(() => expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '1:20' }));
    act(() => { guest.history.back(); });
    await settle();
    await signIn(guest);
    await waitFor(() => expect(accountStore(guest)).toContain('1:20'));
    expect(sent(guest)).toBeGreaterThan(0);
    await guest.view.unmountAsync();
  });

  test('a place kept by an earlier version of the app still opens for a guest, and joins no account', async () => {
    const before = await boot(EC, { token: null });
    await readTo120(before);
    await before.view.unmountAsync();
    const { value } = JSON.parse(before.kv.map.get('sync:progress-sync:v1:device')!).records['reading|bk_genesis'];
    const kv = memoryKv();
    kv.map.set('pos:bk_genesis', JSON.stringify(value));
    hostApi.onMessage = null; hostApi.sent = [];
    const b = await boot(EC, { token: null }, BOOK, kv);
    await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
    act(() => { hostApi.onMessage!({ type: 'ready' }); });
    await waitFor(() => expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '1:20' }));
    // It may be the place of whoever used the phone before, so looking at it joins no account.
    expect(kv.map.get('sync:progress-sync:v1:device') ?? '').not.toContain('1:20');
    act(() => { b.history.push('/account'); });
    await settle();
    await signIn(b);
    expect(accountStore(b)).not.toContain('1:20');
    await b.view.unmountAsync();
  });
});

describe('two people on one phone', () => {
  const signOut = async (b: Booted) => {
    act(() => { b.history.push('/account'); });
    await settle();
    await fireEventAsync.press(b.view.getByTestId('account-signout'));
    await settle();
  };

  test('a page turned while the account is still being checked at launch is kept for that account only', async () => {
    const first = await boot(EC); // the phone knows its account from here on
    await first.view.unmountAsync();
    const jo = await boot(EC, { userAfterMs: 1500 }, BOOK, first.kv);
    hostApi.sent = [];
    await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
    act(() => { hostApi.onMessage!({ type: 'ready' }); });
    await settle();
    act(() => { hostApi.onMessage!({ type: 'page', page: 5, count: 9, offsetPct: 60, anchor: '1:20', user: true }); });
    act(() => { jo.history.push('/'); });
    await settle();
    expect(accountStore(jo)).toContain('1:20');
    expect(sent(jo)).toBe(0);
    await waitFor(() => expect(sent(jo)).toBeGreaterThan(0), { timeout: 4000 });
    expect([...jo.kv.map.keys()].filter((key) => key.startsWith('pos:'))).toEqual([]);
    jo.server.userAfterMs = 0;
    await signOut(jo);
    hostApi.onMessage = null; hostApi.sent = [];
    act(() => { jo.history.push(BOOK); });
    await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
    act(() => { hostApi.onMessage!({ type: 'ready' }); });
    await settle();
    expect(hostApi.sent).not.toContainEqual({ cmd: 'goToAnchor', path: '1:20' });
    expect(jo.kv.map.get('sync:progress-sync:v1:device') ?? '').not.toContain('1:20');
    await jo.view.unmountAsync();
  });
});

describe('the place in a book', () => {
  const page = async (anchor: string, n: number) => {
    act(() => { hostApi.onMessage!({ type: 'page', page: n, count: 9, offsetPct: n * 12, anchor, user: true }); });
    await settle();
  };
  const ready = async () => {
    await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
    act(() => { hostApi.onMessage!({ type: 'ready' }); });
    await settle();
  };
  const fresh = () => { hostApi.onMessage = null; hostApi.sent = []; hostApi.html = ''; };

  test.each([[null], ['tok']])('Continue on Home returns to the verse, also after a restart (RDR-4; token %s)', async (token) => {
    const b = await boot(EC, { token }, `${BOOK}?at=1`);
    await ready(); await page('1', 0); await page('1:20', 5);
    fresh();
    await fireEventAsync.press(b.view.getByTestId('reader-home')); await settle();
    await fireEventAsync.press(b.view.getByTestId('home-hero-primary'));
    await ready();
    expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '1:20' });
    act(() => { b.history.push('/'); });
    await settle();
    await b.view.unmountAsync();

    fresh();
    const again = await boot(EC, { token }, '/', b.kv);
    if (!again.view.queryByTestId('home-hero-primary')) { act(() => { again.history.push('/'); }); await settle(); }
    fresh();
    await fireEventAsync.press(again.view.getByTestId('home-hero-primary'));
    await ready();
    expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '1:20' });
    await again.view.unmountAsync();
  });

  test('reading the summary does not move the place in the book (RDR-5)', async () => {
    const b = await boot(EC, {}, `${BOOK}?at=2`);
    await ready(); await page('2', 0); await page('2:9', 3);
    const pick = async (id: string) => {
      act(() => { hostApi.onMessage!({ type: 'tap', zone: 'center' }); });
      await fireEventAsync.press(b.view.getByTestId('reader-editions-button'));
      fresh();
      await fireEventAsync.press(b.view.getByTestId(`reader-edition-${id}`)); await settle();
      await ready();
    };
    await pick('ed_v1-summary'); await page('p1', 0); await page('p2', 1);
    await pick('ed_v1-brenton');
    expect(hostApi.html).toContain('data-anchor="2:9"');
    expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '2:9' });
    // And the summary keeps its own.
    await pick('ed_v1-summary');
    expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: 'p2' });
    await b.view.unmountAsync();
  });
});

describe('a downloaded book (MED-4)', () => {
  const SUMMARY_READ = '/read/bk_genesis/ed_v1-summary';
  let files: jest.SpyInstance;
  beforeEach(() => {
    // The downloads engine fetches the file itself, with the platform's fetch.
    files = jest.spyOn(globalThis, 'fetch').mockImplementation((async (url: string) => String(url).endsWith('/gone')
      ? new Response('', { status: 500 }) : new Response(SUMMARY_FILE)) as never);
  });
  const download = async (given: Partial<Server> = {}) => {
    const b = await boot(EC, given, '/works/bk_genesis');
    if (!b.view.queryByTestId('shell-download-ed_v1-summary')) await fireEventAsync.press(b.view.getByTestId('shell-work-editions'));
    await fireEventAsync.press(b.view.getByTestId('shell-download-ed_v1-summary'));
    return b;
  };
  const state = (b: Booted) => b.view.getByTestId('shell-download-state-ed_v1-summary');

  test('opens without a connection', async () => {
    const b = await download();
    await waitFor(() => expect(state(b)).toHaveTextContent('Downloaded'));
    b.server.away = true;
    await fireEventAsync.press(b.view.getByTestId('shell-edition-open-ed_v1-summary'));
    await waitFor(() => expect(b.view.getByTestId('shell-screen-reader')).toBeTruthy());
    await waitFor(() => expect(hostApi.html).toContain('Second.'));
    await b.view.unmountAsync();
  });

  test('of one account is not opened for the next person on the phone', async () => {
    const b = await download();
    await waitFor(() => expect(state(b)).toHaveTextContent('Downloaded'));
    act(() => { b.history.push('/account'); });
    await settle();
    await fireEventAsync.press(b.view.getByTestId('account-signout'));
    await settle();
    b.server.away = true;
    act(() => { b.history.push(SUMMARY_READ); });
    await waitFor(() => expect(b.view.getByTestId('shell-reader-error')).toBeTruthy());
    await b.view.unmountAsync();
  });

  test('that failed can be tried again, and any download can be deleted', async () => {
    const b = await download({ fileFails: true });
    await waitFor(() => expect(state(b)).toHaveTextContent('The download did not finish.'));
    b.server.fileFails = false;
    await fireEventAsync.press(b.view.getByTestId('shell-download-retry-ed_v1-summary'));
    await waitFor(() => expect(state(b)).toHaveTextContent('Downloaded'));
    await fireEventAsync.press(b.view.getByTestId('shell-download-delete-ed_v1-summary'));
    await waitFor(() => expect(b.view.getByTestId('shell-download-ed_v1-summary')).toBeTruthy());
    b.server.away = true;
    act(() => { b.history.push(SUMMARY_READ); });
    await waitFor(() => expect(b.view.getByTestId('shell-reader-error')).toBeTruthy());
    expect(files).toHaveBeenCalled();
    await b.view.unmountAsync();
  });
});
