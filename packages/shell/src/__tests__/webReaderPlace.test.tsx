import { act, fireEventAsync, renderAsync, waitFor } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { parseVerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { currentReaderAddress } from '../webReader';
import { EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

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
const BOOK = '/read/bk_genesis/ed_v1-brenton';
type Row = { kind: string; key: string; value: any; updated_at: number };
let n = 0;
async function boot(entry: string, { rows = [] as Row[], kv = memoryKv(), session = 'fixture' as string | null, userMs = 0, configFails = 0, syncDownMs = 0, syncLateMs = 0, syncOn = true, platform = 'web' as 'web' | 'android' } = {}) {
  const returned = jest.fn();
  hostApi.onMessage = null; hostApi.sent = []; hostApi.html = '';
  const upAt = Date.now() + syncDownMs;
  const server = new Map(rows.map((r) => [`${r.kind}|${r.key}`, r]));
  const answers = fixtureFetch({ ...EC_ANSWERS, '/api/v1/content/toc': require('./fixtures/ec-toc.json'),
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
  const view = await renderAsync(<ShellApp config={EC} host={host} />);
  return { view, history, kv, returned, shelf: () => [...server.values()].filter((r) => r.kind === 'library' && r.value).map((r) => r.key), saved: () => server.get('reading|bk_genesis')?.value };
}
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
  await wait(6500);
  await page(2, '1:20', true);
  await wait(4500);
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
  await wait(6000);
  await page(2, '1:20', true);
  await wait(4500);
  await a.view.unmountAsync();
  await wait(300);
  expect(a.saved().anchor.path).toBe('2:3');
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
