import { act, fireEventAsync, renderAsync, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { parseVerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { currentReaderAddress } from '../webReader';
import { AQ_ANSWERS, EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

jest.setTimeout(40000);
// The website's purchase check listens to the page; this test environment has none.
const g = globalThis as Record<string, any>;
const listeners = { addEventListener: () => {}, removeEventListener: () => {} };
const kept = { document: g.document, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener };
beforeAll(() => { Object.assign(g, listeners); g.document = { ...listeners, visibilityState: 'visible' }; });
afterAll(() => { Object.assign(g, kept); });
/** The website's reader and whose place it is: a slow account, a failed one, a guest who leaves, and the next person here. */
const DIR = '../../../../apps/cte/verticals/ethiopiancanon';
const EC = parseVerticalConfig({ ...require(`${DIR}/vertical.json`), theme: require(`${DIR}/theme.json`) });
const REV = require('./fixtures/ec-genesis-brenton-document-ch1-2.json').document.revisionId as string;
const LOCKED = EC_ANSWERS['/api/v1/content/works/bk_genesis/editions/ed_v1-brenton/document'] as object;
const BOOK = '/read/bk_genesis/ed_v1-brenton';
type Row = { kind: string; key: string; value: any; updated_at: number };
let n = 0;
async function boot(entry: string, { rows = [] as Row[], kv = memoryKv(), session = 'fixture' as string | null, userMs = 0, configFails = 0, syncDownMs = 0, syncLateMs = 0, syncOn = true, platform = 'web' as 'web' | 'android', config = EC, content = {} as Record<string, unknown> } = {}) {
  const returned = jest.fn();
  hostApi.onMessage = null; hostApi.sent = []; hostApi.html = '';
  const upAt = Date.now() + syncDownMs;
  const server = new Map(rows.map((r) => [`${r.kind}|${r.key}`, r]));
  const answers = fixtureFetch({ ...EC_ANSWERS, '/api/v1/content/toc': require('./fixtures/ec-toc.json'), ...content,
    '/api/v1/content/works/bk_genesis/editions/ed_v1-summary/document': { ...LOCKED, access: { state: 'locked', offerKey: 'ec-unlock' },
      offers: { 'ec-unlock': { key: 'ec-unlock', title: 'Unlock the study library', body: 'Everything.', cta: 'Unlock' } } },
    '/api/user': { data: { id: 42, name: 'R', email: 'r@example.test' } },
    '/api/app/config': { data: { business: { modules: { progress_sync: syncOn } } } } });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    if (path === '/api/user' && userMs) await new Promise((r) => setTimeout(r, userMs));
    if (path === '/api/app/config' && configFails-- > 0) return new Response('{"message":"down"}', { status: 503 });
    if (path !== '/api/sync/progress') return answers(input, init);
    if (Date.now() < upAt) return new Response('{"message":"down"}', { status: 503 });
    if (init?.method === 'PUT') {
      const { records } = JSON.parse(String(init.body)) as { records: Row[] };
      for (const r of records) { const id = `${r.kind}|${r.key}`; if (!server.has(id) || r.updated_at > server.get(id)!.updated_at) server.set(id, r); }
      return new Response(JSON.stringify({ data: { records: records.map((r) => server.get(`${r.kind}|${r.key}`)), rejected: [] } }));
    }
    if (syncLateMs) { const ms = syncLateMs; syncLateMs = 0; await new Promise((r) => setTimeout(r, ms)); }
    return new Response(JSON.stringify({ data: { records: [...server.values()], cursor: '1' } }));
  }) as typeof globalThis.fetch;
  const history = memoryHistory(entry);
  let token = session;
  const host: ShellHost = { platform, appVersion: '1.0', kv, history, engineFactory: () => new FakeEngine(), hostComponent: FakeHost, fetch,
    session: { get: async () => token, set: async (t) => { token = t; }, clear: async () => { token = null; } },
    ...(platform === 'web' ? { webReader: { unlock: () => {}, takeResume: () => null, returnHere: returned } } : {}),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `web-place-${++n}`) };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  const elsewhere = (r: Row, lateMs = 0) => { server.set(`${r.kind}|${r.key}`, r); syncLateMs = lateMs; };
  /** The same browser and account again: a reload, or somebody signed out or in. */
  const again = async (next: string, nextSession: string | null = 'fixture'): Promise<any> => {
    await view.unmountAsync();
    return boot(next, { kv, content, config, rows: [...server.values()], session: nextSession });
  };
  return { view, history, kv, returned, elsewhere, again, rows: () => [...server.values()], shelf: () => [...server.values()].filter((r) => r.kind === 'library' && r.value).map((r) => r.key), saved: () => server.get('reading|bk_genesis')?.value };
}
afterEach(() => { jest.restoreAllMocks(); });
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const page = async (p: number, anchor: string, user = false) => act(async () => {
  hostApi.onMessage!({ type: 'ready' });
  hostApi.onMessage!({ type: 'page', page: p, count: 5, offsetPct: p * 25, anchor, user });
});
const opened = () => waitFor(() => expect(hostApi.onMessage).not.toBeNull(), { timeout: 12000 });
const account = (): Row => ({ kind: 'reading', key: 'bk_genesis', updated_at: Date.now() - 60_000,
  value: { chapterIndex: 1, pageIndex: 1, offsetPct: 25, anchor: { editionRevisionId: REV, path: '2:3' } } });

test('a slow account check does not cost a signed-in reader their place', async () => {
  const a = await boot(BOOK, { rows: [account()], userMs: 1500 });
  await wait(700);
  expect(hostApi.onMessage).toBeNull(); // no page to turn before the place is known
  await opened();
  expect(hostApi.html).toContain('data-anchor="2:1"');
  await a.view.unmountAsync();
  expect(a.saved().chapterIndex).toBe(1);
});

test('a failed settings answer is asked again, and the place still reaches the account', async () => {
  const a = await boot(BOOK, { rows: [account()], configFails: 1 });
  await opened();
  await page(0, '2');
  await page(2, '2:9', true);
  await wait(4500);
  await a.view.unmountAsync();
  await wait(300);
  expect(a.saved().anchor.path).toBe('2:9');
});

test('while the account’s places cannot be read, pages turned do not replace the place it holds', async () => {
  const a = await boot(BOOK, { rows: [account()], syncDownMs: 5000 });
  await opened();
  expect(hostApi.html).toContain('data-anchor="1:1"');
  await page(0, '1');
  await page(1, '1:9', true);
  await a.view.findByTestId('furthest-prompt', {}, { timeout: 12000 }); // the account answers at last: asked, not replaced
  await a.view.unmountAsync();
  await wait(300);
  expect(a.saved().anchor.path).toBe('2:3');
});

test('an answer that arrives between a page turn and its save keeps the account’s place', async () => {
  const a = await boot(BOOK, { rows: [account()], syncLateMs: 12_300 });
  await opened();
  await page(0, '1');
  await wait(800);
  await page(1, '1:9', true);
  await a.view.findByTestId('furthest-prompt', {}, { timeout: 12000 });
  expect(a.saved().anchor.path).toBe('2:3');
  await page(2, '1:20', true); // they saw it and read on here
  await wait(4500);
  await a.view.unmountAsync();
  await wait(300);
  expect(a.saved().anchor.path).toBe('1:20');
});

test('a book opens at last when the account never answers', async () => {
  const a = await boot(BOOK, { userMs: 60_000 });
  await opened();
  expect(hostApi.html).toContain('data-anchor="1:1"');
  await a.view.unmountAsync();
});

test('a guest’s kept place is not replaced by only looking at a link', async () => {
  const kv = memoryKv();
  const a = await boot(BOOK, { kv, session: null });
  await opened();
  await page(0, '1');
  await page(2, '1:20', true);
  await wait(2500);
  await a.view.unmountAsync();
  const b = await boot(`${BOOK}?at=2:5`, { kv, session: null });
  await opened();
  await page(1, '2:5');
  await wait(2500);
  await b.view.unmountAsync();
  await wait(100);
  const c = await boot(BOOK, { kv, session: null });
  await opened();
  await act(async () => { hostApi.onMessage!({ type: 'ready' }); });
  expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '1:20' });
  await c.view.unmountAsync();
});

test('Home does not offer the last person’s book to the next one here', async () => {
  const kv = memoryKv();
  const a = await boot(BOOK, { kv });
  await opened();
  await page(0, '1', true);
  await wait(500);
  await fireEventAsync.press(a.view.getByTestId('reader-home'));
  expect(await a.view.findByTestId('consumer-home-continue')).toBeTruthy();
  await a.view.unmountAsync();
  const b = await boot('/', { kv, session: null });
  await b.view.findByTestId('consumer-home');
  await wait(1000);
  expect(b.view.queryByTestId('consumer-home-continue')).toBeNull();
  await b.view.unmountAsync();
});

/** Reads Genesis 1:9 here and goes Home. `elsewhere` is what another device saved, `ago` ms before or after that. */
const readHereThen = async (elsewhere: (now: number) => Row[]) => {
  const kv = memoryKv();
  const a = await boot(BOOK, { kv });
  await opened();
  await page(0, '1');
  await page(1, '1:9', true);
  await wait(300);
  await a.view.unmountAsync();
  const b = await boot('/', { kv, rows: elsewhere(Date.now()) });
  await b.view.findByTestId('consumer-home');
  await wait(1500);
  return b;
};
const row = (key: string, chapter: number, path: string, updated_at: number): Row => ({ kind: 'reading', key, updated_at,
  value: { chapterIndex: chapter - 1, pageIndex: 1, offsetPct: 25, anchor: { editionRevisionId: REV, path } } });
const continueTo = async (b: Awaited<ReturnType<typeof boot>>) => {
  hostApi.onMessage = null; hostApi.sent = [];
  await fireEventAsync.press(b.view.getByTestId('consumer-home-continue-open'));
  await opened();
  await act(async () => { hostApi.onMessage!({ type: 'ready' }); });
};

test('Continue on Home names and opens the place read last on another device', async () => {
  const b = await readHereThen((now) => [row('bk_genesis', 2, '2:3', now + 60_000)]);
  expect(b.view.getByText('Genesis 2')).toBeTruthy();
  await continueTo(b);
  expect(hostApi.html).toContain('data-anchor="2:1"');
  expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '2:3' });
  await page(2, '2:9', true);
  await wait(4500);
  await b.view.unmountAsync();
  await wait(300);
  expect(b.saved().anchor.path).toBe('2:9');
});

test('Continue on Home opens this browser’s place when that is the newer one', async () => {
  const b = await readHereThen((now) => [row('bk_genesis', 2, '2:3', now - 60_000)]);
  expect(b.view.getByText('Genesis 1')).toBeTruthy();
  await continueTo(b);
  expect(hostApi.html).toContain('data-anchor="1:1"');
  expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '1:9' });
  await b.view.unmountAsync();
});

test('Continue on Home follows the newest place across two books', async () => {
  const later = await readHereThen((now) => [row('bk_genesis', 2, '2:3', now - 60_000), row('bk_exodus', 3, '3:1', now + 60_000), row('lesson:foundation.1', 1, '1', now + 90_000)]);
  expect(later.view.getByText('Exodus 3')).toBeTruthy();
  await fireEventAsync.press(later.view.getByTestId('consumer-home-continue-open'));
  expect(later.history.current()).toMatch(/^\/read\/bk_exodus\/ed_v2-brenton/);
  await later.view.unmountAsync();
  const earlier = await readHereThen((now) => [row('bk_exodus', 3, '3:1', now - 60_000)]);
  expect(earlier.view.getByText('Genesis 1')).toBeTruthy();
  await earlier.view.unmountAsync();
});

test('Aquinas: Continue on Home names the article read last on another device, in a question not opened here', async () => {
  const dir = DIR.replace('ethiopiancanon', 'aquinas');
  const config = parseVerticalConfig({ ...require(`${dir}/vertical.json`), theme: require(`${dir}/theme.json`) });
  const b = await boot('/', { config, rows: [row('bk_summa-theologiae:I.2.3', 1, 'I.2.3.intro', Date.now() - 60_000), row('bk_summa-theologiae:I.1.1', 1, 'I.1.1.intro', Date.now() - 90_000)],
    content: { ...AQ_ANSWERS, '/api/v1/content/toc': require('./fixtures/aq-toc.json'), '/api/v1/content/toc?node=I.2': require('./fixtures/aq-toc-node-I.2.json') } });
  await waitFor(() => expect(b.view.getByText(/^ST I, q. 2, a. 3/)).toBeTruthy(), { timeout: 5000 });
  await fireEventAsync.press(b.view.getByTestId('consumer-home-continue-open'));
  expect(b.history.current()).toBe('/read/bk_summa-theologiae/ed_summa-theologiae-1920?unit=I.2.3');
  await b.view.unmountAsync();
});

/** A book open at 1:20 while another device reads on to 2:3 and the account says so. */
const openWhileReadElsewhere = async ({ see = true, before = async (_: any) => {} } = {}) => {
  const states: Array<(state: string) => void> = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, f: (state: string) => void) => { states.push(f); return { remove: () => { states.splice(states.indexOf(f), 1); } }; }) as never);
  const b = await boot(BOOK, { rows: [row('bk_genesis', 1, '1:9', Date.now() - 60_000)] });
  await opened();
  await page(2, '1:20', true);
  await wait(4500);
  b.elsewhere(row('bk_genesis', 2, '2:3', Date.now()));
  await page(3, '1:28', true);
  await before(b.view);
  await act(async () => { [...states].forEach((f) => f('active')); }); // the page is asked again while it stays on screen
  if (see) await b.view.findByTestId('furthest-prompt', {}, { timeout: 6000 });
  return b;
};

test('a newer place that arrives while they read is offered; staying saves what they read from then on', async () => {
  const b = await openWhileReadElsewhere();
  expect(b.saved().anchor.path).toBe('2:3');
  await fireEventAsync.press(b.view.getByTestId('furthest-dismiss'));
  expect(b.view.queryByTestId('furthest-prompt')).toBeNull();
  await wait(4500);
  expect(b.saved().anchor.path).toBe('1:28');
  await b.view.unmountAsync();
});

test('a newer place that arrives while they read is offered; Go shows it and reads on from there', async () => {
  const b = await openWhileReadElsewhere();
  await fireEventAsync.press(b.view.getByTestId('furthest-go'));
  await waitFor(() => expect(hostApi.html).toContain('data-anchor="2:1"'));
  await page(2, '2:9', true);
  await wait(4500);
  expect(b.saved().anchor.path).toBe('2:9');
  await b.view.unmountAsync();
});

test('the offered place is asked about once: a reload after staying opens their own place, and the next pages are saved', async () => {
  const b = await openWhileReadElsewhere();
  await fireEventAsync.press(b.view.getByTestId('furthest-dismiss'));
  await wait(4500);
  const later = await b.again(BOOK);
  await opened();
  await page(3, '1:28');
  await page(4, '1:31', true);
  await wait(4500);
  expect(later.view.queryByTestId('furthest-prompt')).toBeNull();
  expect(later.saved().anchor.path).toBe('1:31');
  await later.view.unmountAsync();
});

test('reloading before answering: their own place opens, the other one is offered again, and nothing is lost', async () => {
  const b = await openWhileReadElsewhere();
  await wait(3000);
  const later = await b.again(BOOK);
  await opened();
  await act(async () => { hostApi.onMessage!({ type: 'ready' }); });
  expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '1:28' });
  await page(3, '1:28');
  await later.view.findByTestId('furthest-prompt', {}, { timeout: 6000 });
  await wait(3000); // opening the book is no answer
  expect(later.saved().anchor.path).toBe('2:3');
  const third = await later.again(BOOK);
  await opened();
  await page(3, '1:28');
  await third.view.findByTestId('furthest-prompt', {}, { timeout: 6000 });
  await page(4, '1:31', true);
  await wait(4500);
  expect(third.saved().anchor.path).toBe('1:31');
  await third.view.unmountAsync();
});

test('the place is not offered under the open menu', async () => {
  const b = await openWhileReadElsewhere({ see: false, before: async (v) => { await fireEventAsync.press(v.getByTestId('reader-app-bar-menu')); } });
  await wait(4000);
  expect(b.view.queryByTestId('furthest-prompt')).toBeNull();
  await fireEventAsync.press(b.view.getByTestId('navigator-close'));
  await b.view.findByTestId('furthest-prompt', {}, { timeout: 6000 });
  await b.view.unmountAsync();
});

test('Continue on Home opens the other device’s place it names, also when it was offered here before', async () => {
  const b = await openWhileReadElsewhere();
  await wait(3000);
  const home = await b.again('/');
  await home.view.findByTestId('consumer-home-continue');
  await wait(1500);
  const named = home.view.queryByText('Genesis 2') ? '2:1' : '1:1';
  await continueTo(home);
  expect(hostApi.html).toContain(`data-anchor="${named}"`);
  await home.view.unmountAsync();
});

test('a locked page between two readings: it offers nothing, keeps nothing, and later pages still reach the account', async () => {
  const b = await openWhileReadElsewhere();
  await fireEventAsync.press(b.view.getByTestId('furthest-dismiss'));
  await wait(4500);
  const locked = await b.again('/read/bk_genesis/ed_v1-summary');
  expect(await locked.view.findByTestId('shell-reader-locked')).toBeTruthy();
  await wait(4500);
  expect(locked.view.queryByTestId('furthest-prompt')).toBeNull();
  expect(locked.saved().anchor.path).toBe('1:28');
  const back = await locked.again(BOOK);
  await opened();
  await page(3, '1:28');
  await page(4, '1:31', true);
  await wait(4500);
  expect(back.saved().anchor.path).toBe('1:31');
  await back.view.unmountAsync();
});

test('signing out and in again does not strand what they read: later pages reach the account', async () => {
  const b = await openWhileReadElsewhere();
  await fireEventAsync.press(b.view.getByTestId('furthest-dismiss'));
  await wait(4500);
  const guest = await b.again(BOOK, null);
  await opened();
  await page(0, '1');
  await guest.view.unmountAsync();
  const back = await b.again(BOOK, 'fixture');
  await opened();
  await page(3, '1:28');
  await page(4, '1:31', true);
  await wait(4500);
  expect(back.saved().anchor.path).toBe('1:31');
  await back.view.unmountAsync();
});

test('a guest who only looks at a link goes on from where they read last', async () => {
  const kv = memoryKv();
  const a = await boot('/read/bk_genesis/ed_v1-brenton', { kv, session: null });
  await opened();
  await page(0, '1');
  await page(2, '1:20', true);
  await wait(2500);
  const b = await a.again(`${BOOK}?at=2:3`, null);
  await opened();
  await page(0, '2:3');
  await wait(1500);
  const home = await b.again('/', null);
  await home.view.findByTestId('consumer-home-continue');
  expect(home.view.getByText('Genesis 1')).toBeTruthy();
  await home.view.unmountAsync();
});

test('only looking at a link does not make it the place Home goes on from', async () => {
  const kv = memoryKv();
  const rows = [row('bk_genesis', 2, '2:3', Date.now() - 60_000)];
  const a = await boot(`${BOOK}?at=1:5`, { kv, rows });
  await opened();
  await page(0, '1:5');
  await wait(500);
  await fireEventAsync.press(a.view.getByTestId('reader-home'));
  await a.view.findByTestId('consumer-home-continue');
  await wait(800);
  expect(a.view.getByText('Genesis 2')).toBeTruthy();
  await a.view.unmountAsync();
});

test('a place read on offline is not lost to an older one from another device', async () => {
  const kv = memoryKv();
  const a = await boot(BOOK, { kv, syncDownMs: 60_000 });
  await opened();
  await page(0, '1');
  await page(1, '1:9', true);
  await wait(2500);
  await a.view.unmountAsync();
  const b = await boot('/', { kv, rows: [row('bk_genesis', 2, '2:3', Date.now() - 30_000)] });
  await b.view.findByTestId('consumer-home-continue');
  await wait(1500);
  expect(b.view.getByText('Genesis 1')).toBeTruthy();
  await continueTo(b);
  expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '1:9' });
  await b.view.findByTestId('furthest-prompt', {}, { timeout: 6000 }); // the other place was never shown here: offered first
  expect(b.saved().anchor.path).toBe('2:3');
  await page(3, '1:28', true);
  await wait(4500);
  await b.view.unmountAsync();
  await wait(300);
  expect(b.saved().anchor.path).toBe('1:28');
});

test('Home left open while they read on elsewhere: Continue and a turned page keep that place', async () => {
  const b = await readHereThen((now) => [row('bk_genesis', 1, '1:9', now - 60_000)]);
  expect(b.view.getByText('Genesis 1')).toBeTruthy();
  b.elsewhere(row('bk_genesis', 2, '2:3', Date.now()), 6000); // and the account answers slowly
  await continueTo(b);
  expect(hostApi.html).toContain('data-anchor="1:1"');
  await page(1, '1:9');
  await page(2, '1:20', true);
  await b.view.findByTestId('furthest-prompt', {}, { timeout: 12000 });
  await wait(3000); // the page turned before it was shown does not count
  await b.view.unmountAsync();
  await wait(300);
  expect(b.saved().anchor.path).toBe('2:3');
});

test('a book left open while they read on elsewhere: coming back shows that place', async () => {
  const back: Array<(state: string) => void> = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, f: (state: string) => void) => { back.push(f); return { remove: () => { back.splice(back.indexOf(f), 1); } }; }) as never);
  const b = await boot(BOOK, { rows: [row('bk_genesis', 1, '1:9', Date.now() - 60_000)] });
  await opened();
  await page(2, '1:20', true);
  await wait(4500);
  expect(b.saved().anchor.path).toBe('1:20');
  await act(async () => { [...back].forEach((f) => f('background')); });
  await wait(300);
  b.elsewhere(row('bk_genesis', 2, '2:3', Date.now()));
  await act(async () => { [...back].forEach((f) => f('active')); });
  await waitFor(() => expect(hostApi.html).toContain('data-anchor="2:1"'), { timeout: 5000 });
  await page(2, '2:9', true);
  await wait(4500);
  await b.view.unmountAsync();
  await wait(300);
  expect(b.saved().anchor.path).toBe('2:9');
});

test('Add to Library saves the book to the account and stays saved', async () => {
  const a = await boot(BOOK);
  await opened();
  const add = await a.view.findByLabelText('Add to Library');
  await fireEventAsync.press(add);
  expect(await a.view.findByLabelText('In your library')).toBeTruthy();
  await waitFor(() => expect(a.shelf()).toEqual(['bk_genesis']), { timeout: 8000 });
  await a.view.unmountAsync();
});

test('a guest’s Add to Library asks to sign in first, and the book is saved once they have', async () => {
  const kv = memoryKv();
  const a = await boot(BOOK, { kv, session: null });
  await opened();
  await fireEventAsync.press(await a.view.findByLabelText('Add to Library'));
  await waitFor(() => expect(a.history.current()).toBe('/account'));
  expect(a.returned).toHaveBeenCalled();
  await a.view.unmountAsync();
  const b = await boot(BOOK, { kv });
  await opened();
  expect(await b.view.findByLabelText('In your library')).toBeTruthy();
  await waitFor(() => expect(b.shelf()).toEqual(['bk_genesis']), { timeout: 8000 });
  await b.view.unmountAsync();
});

test('a guest who adds two books gets both; without account sync on the server there is no button', async () => {
  const kv = memoryKv();
  await kv.set('library:pending', JSON.stringify([{ workId: 'bk_exodus', at: Date.now() }]));
  const a = await boot(BOOK, { kv, session: null });
  await opened();
  await fireEventAsync.press(await a.view.findByLabelText('Add to Library'));
  await waitFor(() => expect(a.history.current()).toBe('/account'));
  await a.view.unmountAsync();
  const b = await boot(BOOK, { kv });
  await waitFor(() => expect(b.shelf().sort()).toEqual(['bk_exodus', 'bk_genesis']), { timeout: 8000 });
  await b.view.unmountAsync();
  const c = await boot(BOOK, { session: null, syncOn: false });
  await opened();
  await wait(300);
  expect(c.view.queryByTestId('reader-library')).toBeNull();
  await c.view.unmountAsync();
});

test('the phone apps have the same button', async () => {
  const a = await boot(BOOK, { platform: 'android' });
  await opened();
  await fireEventAsync.press(await a.view.findByLabelText('Add to Library'));
  await waitFor(() => expect(a.shelf()).toEqual(['bk_genesis']), { timeout: 8000 });
  await a.view.unmountAsync();
});

test('a broken address is no old link, and does not stop the page', () => {
  expect(currentReaderAddress('/read/bk_genesis/%FF', '?at=p12&chapter=8')).toBeNull();
});
