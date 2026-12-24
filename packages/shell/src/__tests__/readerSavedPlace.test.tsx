import { act, fireEventAsync, renderAsync, waitFor, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { parseVerticalConfig } from '../config';
import { routeStorageKey } from '../placeRestore';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

jest.setTimeout(40000);
/**
 * RDR-1 through the whole phone shell: which openings are a place the reader chose. A chapter picked in the app's menus is; a link, the
 * shell putting back its last screen, and a change of edition are not (the reader's own rules: packages/reader ReaderSavedPlace).
 */
const DIR = '../../../../apps/cte/verticals/ethiopiancanon';
const EC = parseVerticalConfig({ ...require(`${DIR}/vertical.json`), theme: require(`${DIR}/theme.json`) });
const W = '/api/v1/content/works/bk_genesis/editions';
const REV = require('./fixtures/ec-genesis-brenton-document-ch1-2.json').document.revisionId as string;
const other = JSON.parse(JSON.stringify(require('./fixtures/ec-genesis-brenton-document-ch1-2.json')));
other.document.revisionId = 'rev:kjv';
type Row = { kind: string; key: string; value: any; updated_at: number };
let n = 0;
async function boot(entry: string, rows: Row[], { kv = memoryKv(), pullMs = 0 } = {}) {
  hostApi.onMessage = null; hostApi.sent = []; hostApi.html = '';
  const server = new Map(rows.map((r) => [`${r.kind}|${r.key}`, r]));
  const pushed: Row[] = [];
  const answers = fixtureFetch({ ...EC_ANSWERS, '/api/v1/content/toc': require('./fixtures/ec-toc.json'),
    [`${W}/ed_v1-kjv/document`]: other,
    '/api/user': { data: { id: 42, name: 'R', email: 'r@example.test' } },
    '/api/app/config': { data: { business: { modules: { progress_sync: true } } } } });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!new URL(String(input)).pathname.endsWith('/api/sync/progress')) return answers(input, init);
    if (init?.method === 'PUT') {
      const { records } = JSON.parse(String(init.body)) as { records: Row[] };
      for (const r of records) { pushed.push(r); const id = `${r.kind}|${r.key}`; if (!server.has(id) || r.updated_at > server.get(id)!.updated_at) server.set(id, r); }
      return new Response(JSON.stringify({ data: { records: records.map((r) => server.get(`${r.kind}|${r.key}`)), rejected: [] } }));
    }
    if (pullMs) await new Promise((r) => setTimeout(r, pullMs));
    return new Response(JSON.stringify({ data: { records: [...server.values()], cursor: '1' } }));
  }) as typeof globalThis.fetch;
  const history = memoryHistory(entry);
  const host: ShellHost = { platform: 'android', appVersion: '0.1.0', kv, history, engineFactory: () => new FakeEngine(), hostComponent: FakeHost,
    session: { get: async () => 'fixture', set: async () => {}, clear: async () => {} }, fetch,
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `saved-place-${++n}`) };
  const view = await renderAsync(<ShellApp config={EC} host={host} />);
  return { view, history, kv, server, pushed, saved: () => server.get('reading|bk_genesis')?.value };
}
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const page = async (p: number, anchor: string, user = false) => act(async () => {
  hostApi.onMessage!({ type: 'ready' });
  hostApi.onMessage!({ type: 'page', page: p, count: 5, offsetPct: p * 25, anchor, user });
});
const opened = async () => { await waitFor(() => expect(hostApi.onMessage).not.toBeNull(), { timeout: 8000 }); await wait(300); };
const onChapter2 = () => hostApi.html.includes('data-anchor="2:1"');
const place = (chapterIndex: number, anchor: string, ago: number): Row => ({ kind: 'reading', key: 'bk_genesis', updated_at: Date.now() - ago,
  value: { chapterIndex, pageIndex: 1, offsetPct: 25, anchor: { editionRevisionId: REV, path: anchor } } });

const openMenuAndPick = async (a: Awaited<ReturnType<typeof boot>>, ids: string[]) => {
  const menu = await a.view.findByTestId('navigator-menu');
  for (const id of ids) await fireEventAsync.press(within(menu).getByTestId(`navigator-row-${id}`));
};
const close = async (a: Awaited<ReturnType<typeof boot>>) => { await a.view.unmountAsync(); await wait(300); };

test('with the book open, picking Genesis 2 in the app menu saves Genesis 2', async () => {
  const a = await boot('/read/bk_genesis/ed_v1-brenton', []);
  await opened();
  await page(0, '1');
  await act(async () => { hostApi.onMessage!({ type: 'tap', zone: 'center' }); });
  await fireEventAsync.press(within(a.view.getByTestId('shell-screen-reader')).getByTestId('reader-action-menu'));
  await openMenuAndPick(a, ['ed_v1-brenton#2']);
  await waitFor(() => expect(onChapter2()).toBe(true));
  await page(0, '2');
  await wait(4500);
  await close(a);
  expect(a.saved()).toEqual(expect.objectContaining({ chapterIndex: 1 }));
});

test('the same pick from Home saves Genesis 2, over an older place that arrives late', async () => {
  const a = await boot('/', [place(0, '1:3', 60_000)], { pullMs: 3000 });
  await waitFor(() => expect(a.view.getByLabelText('Open navigation menu')).toBeTruthy());
  await wait(500);
  await fireEventAsync.press(a.view.getByLabelText('Open navigation menu'));
  await openMenuAndPick(a, ['canon-book-1', 'ed_v1-brenton#2']);
  await opened();
  await page(0, '2');
  await wait(6000);
  expect(onChapter2()).toBe(true);
  await close(a);
  expect(a.saved()).toEqual(expect.objectContaining({ chapterIndex: 1 }));
});

test('picking the chapter a link already opened saves it', async () => {
  const a = await boot('/read/bk_genesis/ed_v1-brenton?at=2', [place(0, '1:3', 60_000)]);
  await opened();
  await page(0, '2');
  await wait(3000);
  expect(a.saved()).toEqual(expect.objectContaining({ chapterIndex: 0 }));
  await act(async () => { hostApi.onMessage!({ type: 'tap', zone: 'center' }); });
  await fireEventAsync.press(within(a.view.getByTestId('shell-screen-reader')).getByTestId('reader-action-menu'));
  await openMenuAndPick(a, ['ed_v1-brenton#2']);
  await wait(4500);
  await close(a);
  expect(a.saved()).toEqual(expect.objectContaining({ chapterIndex: 1 }));
});

test('switching edition after a link opened Genesis 2 keeps Genesis 2, and saves nothing', async () => {
  const a = await boot('/read/bk_genesis/ed_v1-brenton?at=2', [place(0, '1:3', 60_000)]);
  await opened();
  await page(0, '2');
  await wait(3000);
  await act(async () => { hostApi.onMessage!({ type: 'tap', zone: 'center' }); });
  await fireEventAsync.press(a.view.getByTestId('reader-editions-button'));
  await fireEventAsync.press(a.view.getByTestId('reader-edition-ed_v1-kjv'));
  await wait(1500);
  expect(a.history.current()).toContain('ed_v1-kjv');
  await page(0, '2');
  await wait(2500);
  expect(onChapter2()).toBe(true);
  await close(a);
  expect(a.saved()).toEqual(expect.objectContaining({ chapterIndex: 0 }));
});

const remember = (kv: ReturnType<typeof memoryKv>, at: string, ago: number) =>
  kv.map.set(routeStorageKey('ethiopiancanon'), JSON.stringify({ v: 1, path: `/read/bk_genesis/ed_v1-brenton?at=${encodeURIComponent(at)}`, savedAt: Date.now() - ago }));

test.each([['answering at once', 0], ['answering late', 4000]])('the app reopened on its remembered page goes to a newer place of the account, %s', async (_n, pullMs) => {
  const kv = memoryKv();
  remember(kv, '1:3', 86_400_000);
  const a = await boot('/', [place(1, '2:3', 60_000)], { kv, pullMs });
  await opened();
  await page(1, '1:3');
  await wait(pullMs + 3000);
  expect(onChapter2()).toBe(true);
  await page(1, '2:3');
  await wait(3000);
  expect(onChapter2()).toBe(true);
  await close(a);
  expect(a.saved()).toEqual(expect.objectContaining({ chapterIndex: 1 }));
});

test('the app reopened on a page newer than the account place stays on it', async () => {
  const kv = memoryKv();
  remember(kv, '2:3', 60_000);
  const a = await boot('/', [place(0, '1:3', 86_400_000)], { kv });
  await opened();
  await page(1, '2:3');
  await wait(3000);
  expect(onChapter2()).toBe(true);
  await close(a);
});

test('waiting on a page, or being restarted on it, does not make it newer', async () => {
  const kv = memoryKv();
  remember(kv, '1:3', 86_400_000);
  const a = await boot('/', [], { kv });
  await opened();
  await page(1, '1:3');
  await wait(500);
  await close(a);
  const saved = JSON.parse(kv.map.get(routeStorageKey('ethiopiancanon'))!);
  expect(saved.path).toContain('1%3A3');
  expect(Date.now() - saved.savedAt).toBeGreaterThan(80_000_000);
});

const switchEdition = async (a: Awaited<ReturnType<typeof boot>>) => {
  await act(async () => { hostApi.onMessage!({ type: 'tap', zone: 'center' }); });
  await fireEventAsync.press(a.view.getByTestId('reader-editions-button'));
  await fireEventAsync.press(a.view.getByTestId('reader-edition-ed_v1-kjv'));
  await wait(1500);
};

test('switching edition on the remembered page keeps the page, and still gives way to a newer place of the account', async () => {
  const kv = memoryKv();
  remember(kv, '2', 60_000);
  const a = await boot('/', [place(0, '1:3', 86_400_000)], { kv });
  await opened();
  await page(0, '2');
  await wait(3000);
  await switchEdition(a);
  expect(a.history.current()).toContain('ed_v1-kjv');
  expect(onChapter2()).toBe(true);
  await page(0, '2');
  a.server.set('reading|bk_genesis', { ...place(0, '1:5', 1_000), value: { ...place(0, '1:5', 0).value, anchor: { editionRevisionId: 'rev:kjv', path: '1:5' } } });
  await close(a);
  expect(JSON.parse(kv.map.get(routeStorageKey('ethiopiancanon'))!).savedAt).toBeLessThan(Date.now() - 50_000);
  const again = await boot('/', [...a.server.values()], { kv });
  await opened();
  await wait(3000);
  expect(onChapter2()).toBe(false);
  await close(again);
});

test('the same page reporting another first verse is not a visit: a newer place still wins after a restart', async () => {
  const kv = memoryKv();
  remember(kv, '1:3', 86_400_000);
  const first = await boot('/', [], { kv, pullMs: 60_000 });
  await opened();
  await page(1, '1:2');
  await wait(3500);
  await close(first);
  const kept = JSON.parse(kv.map.get(routeStorageKey('ethiopiancanon'))!);
  expect(kept.path).toContain('1%3A2');
  expect(Date.now() - kept.savedAt).toBeGreaterThan(80_000_000);
  const a = await boot('/', [place(1, '2:3', 60_000)], { kv });
  await opened();
  await page(1, '1:2');
  await wait(3000);
  expect(onChapter2()).toBe(true);
  await close(a);
});

test('a page turn is a visit: the remembered page is as new as the turn', async () => {
  const kv = memoryKv();
  remember(kv, '1:3', 86_400_000);
  const a = await boot('/', [], { kv });
  await opened();
  await page(1, '1:3');
  await page(2, '1:7', true);
  await wait(500);
  await close(a);
  expect(Date.now() - JSON.parse(kv.map.get(routeStorageKey('ethiopiancanon'))!).savedAt).toBeLessThan(60_000);
});
