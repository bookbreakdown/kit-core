import { act, fireEventAsync, renderAsync, waitFor } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { dailyDateKey } from '@libraryofages/kit-core';
import { parseVerticalConfig } from '../config';
import { lastPlaceKey } from '../navigator/placeMemory';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { currentReaderAddress, type WebReader } from '../webReader';
import { AQ_ANSWERS, EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

jest.setTimeout(40000);
/** The website with the app's own reader (`ShellHost.webReader`), and the same website without it. */
const DIR = '../../../../apps/cte/verticals/ethiopiancanon';
const EC = parseVerticalConfig({ ...require(`${DIR}/vertical.json`), theme: require(`${DIR}/theme.json`) });
const W = '/api/v1/content/works/bk_genesis/editions/ed_v1-brenton';
const toc = require('./fixtures/ec-toc.json');
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const offers = { 'ec-unlock': { key: 'ec-unlock', title: 'Unlock the study library', body: 'Everything.', cta: 'Unlock' } };
const daily = require('./fixtures/ec-daily.json');
const DAY = dailyDateKey(new Date());
const dailyPath = async () => {
  const seen: string[] = [];
  const { createContentClient } = require('../content');
  await createContentClient(async (p: string) => { seen.push(p); return null; }).daily(DAY).catch(() => {});
  return seen[0];
};
let n = 0;
async function boot(entry: string, { on = true, answers = {}, kv = memoryKv(), resume = null as string | null, session = null as string | null, status = {} as Record<string, number>, config = EC } = {}) {
  hostApi.onMessage = null; hostApi.sent = []; hostApi.html = '';
  const history = memoryHistory(entry);
  const web = { unlock: jest.fn(), takeResume: jest.fn(() => { const r = resume; resume = null; return r; }) } satisfies WebReader;
  const engine = new FakeEngine();
  const base = fixtureFetch({ ...EC_ANSWERS, '/api/v1/content/toc': toc, ...answers });
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const code = status[new URL(String(input)).pathname];
    return code ? new Response('{"message":"down"}', { status: code }) : base(input, init);
  }) as typeof globalThis.fetch;
  const host: ShellHost = { platform: 'web', appVersion: '1.0', kv, history, engineFactory: () => engine, hostComponent: FakeHost,
    session: { get: async () => session, set: async () => {}, clear: async () => {} }, fetch, ...(on ? { webReader: web } : {}),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `web-reader-${++n}`) };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, web, engine, kv };
}
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const page = (p: number, count: number, anchor: string) => act(async () => {
  hostApi.onMessage!({ type: 'ready' });
  hostApi.onMessage!({ type: 'page', page: p, count, offsetPct: 0, anchor, user: true });
});
const opened = () => waitFor(() => expect(hostApi.onMessage).not.toBeNull(), { timeout: 8000 });

const lockedAudio = () => ({ playlist: { ...copy(EC_ANSWERS[`${W}/audio`] as { playlist: object }).playlist, tracks: [] }, offers });
const lockedToc = () => {
  const t = copy(toc);
  const walk = (x: any) => { if (x.listen) x.listen = { state: 'locked', offerKey: 'ec-unlock' }; x.children?.forEach(walk); };
  walk(t.root);
  return { ...t, offers };
};

test('a book opens in the app’s reader with its controls in reach, and Home leads back', async () => {
  const { view, history } = await boot('/read/bk_genesis/ed_v1-brenton');
  await opened();
  await page(0, 3, '1:1');
  const controls = view.getByLabelText('Reading controls');
  expect(controls.props.accessibilityState.expanded).toBe(false);
  await fireEventAsync.press(controls);
  expect(view.getByTestId('reader-toc-button')).toBeTruthy();
  expect(view.getByTestId('reader-settings-button')).toBeTruthy();
  expect(view.getByLabelText('Next page')).toBeTruthy();
  await fireEventAsync.press(view.getByTestId('reader-home'));
  expect(history.current()).toBe('/home');
  await view.unmountAsync();
});

test('Listen on a locked chapter opens the unlock page and names the place to come back to', async () => {
  const { view, web } = await boot('/read/bk_genesis/ed_v1-brenton?at=1:3', { answers: { [`${W}/audio`]: lockedAudio(), '/api/v1/content/toc': lockedToc() } });
  await opened();
  await page(0, 3, '1:3');
  await fireEventAsync.press(await view.findByTestId('reader-app-bar-listen'));
  await waitFor(() => expect(web.unlock).toHaveBeenCalledWith({ path: '/read/bk_genesis/ed_v1-brenton?at=1:3', intent: 'listen' }));
  expect(view.queryByTestId('shell-offer-ec-unlock')).toBeNull();
  await view.unmountAsync();
});

test('a locked note shows no text and its button opens the unlock page for that note', async () => {
  const notes = copy(EC_ANSWERS[`${W}/annotations`]) as any;
  notes.offers = offers;
  notes.annotations[0].access = { state: 'locked', offerKey: 'ec-unlock', label: 'Included with the unlock' };
  const { view, web } = await boot('/read/bk_genesis/ed_v1-brenton', { answers: { [`${W}/annotations`]: notes } });
  await opened();
  await page(0, 3, '1:1');
  await act(async () => { hostApi.onMessage!({ type: 'note', id: '1' }); });
  expect(view.queryByTestId('reader-note-body')).toBeNull();
  await fireEventAsync.press(view.getByTestId('shell-offer-buy'));
  expect(web.unlock).toHaveBeenCalledWith({ path: '/read/bk_genesis/ed_v1-brenton?at=1%3A1', intent: 'note:1' });
  await view.unmountAsync();
});

test('back from the unlock page the recording starts, once; still locked, nothing happens', async () => {
  const a = await boot('/read/bk_genesis/ed_v1-brenton?at=1', { resume: 'listen' });
  await opened();
  await page(0, 3, '1');
  await waitFor(() => expect(a.engine.st.playing).toBe(true), { timeout: 8000 });
  await a.view.unmountAsync();
  const b = await boot('/read/bk_genesis/ed_v1-brenton?at=1', { resume: 'listen', answers: { [`${W}/audio`]: lockedAudio(), '/api/v1/content/toc': lockedToc() } });
  await opened();
  await page(0, 3, '1');
  await wait(1500);
  expect(b.engine.st.playing).toBe(false);
  expect(b.web.unlock).not.toHaveBeenCalled();
  await b.view.unmountAsync();
});

test('a locked page has the reader’s header, the phones’ offer, and Listen only for the free sample', async () => {
  const summary = '/api/v1/content/works/bk_genesis/editions/ed_v1-summary';
  const text = copy(EC_ANSWERS[`${W}/document`]) as any;
  text.access = { state: 'locked', offerKey: 'ec-unlock' };
  text.offers = offers;
  const { view, web, engine, history } = await boot('/read/bk_genesis/ed_v1-summary', { answers: { [`${summary}/document`]: text } });
  expect(await view.findByTestId('shell-reader-locked')).toBeTruthy();
  expect(await view.findByTestId('reader-app-bar-title')).toHaveTextContent('Genesis · Summary');
  expect(view.getByTestId('reader-app-bar-menu')).toBeTruthy();
  expect(view.queryByTestId('reader-app-bar-controls')).toBeNull();
  expect(view.queryByTestId('reader-locked-listen')).toBeNull();
  expect(view.queryByTestId('reader-app-bar-listen')).toBeNull();
  await fireEventAsync.press(view.getByTestId('shell-offer-buy'));
  expect(web.unlock).toHaveBeenCalledWith({ path: '/read/bk_genesis/ed_v1-summary', intent: 'read' });
  await fireEventAsync.press(await view.findByTestId('offer-sample'));
  await waitFor(() => expect(engine.st.playing).toBe(true), { timeout: 8000 });
  expect(history.current()).toContain('/read/bk_genesis/ed_v1-brenton');
  await view.unmountAsync();
});

test('back from the unlock page where the browser refuses sound: one Play button, and no player strip yet', async () => {
  const start = FakeEngine.prototype.play;
  FakeEngine.prototype.play = async () => {};
  const { view, engine } = await boot('/read/bk_genesis/ed_v1-brenton?at=1', { resume: 'listen' });
  await opened();
  await page(0, 3, '1');
  await waitFor(() => expect(engine.loads.length).toBeGreaterThan(0), { timeout: 8000 });
  await wait(300);
  expect(view.getByTestId('reader-app-bar-listen')).toHaveTextContent(/Play Genesis 1/);
  expect(view.queryByTestId('mini-player')).toBeNull();
  FakeEngine.prototype.play = start;
  await fireEventAsync.press(view.getByTestId('reader-app-bar-listen'));
  await waitFor(() => expect(engine.st.playing).toBe(true));
  expect(await view.findByTestId('mini-player')).toBeTruthy();
  await view.unmountAsync();
});

test('a link’s place stays in the address when the first page reports arrive together', async () => {
  const { view, history } = await boot('/read/bk_genesis/ed_v1-brenton?at=2:9');
  await opened();
  await act(async () => {
    const report = (p: number, anchor: string) => hostApi.onMessage!({ type: 'page', page: p, count: 6, offsetPct: 0, anchor, user: false });
    hostApi.onMessage!({ type: 'ready' });
    report(0, '2'); // the chapter as it first lies there
    report(0, '2');
    report(2, '2:9'); // and at the place, before anything was drawn again
  });
  await wait(300);
  expect(decodeURIComponent(history.current())).toContain('at=2:9');
  await view.unmountAsync();
});

test('back from the unlock page the note opens', async () => {
  const { view } = await boot('/read/bk_genesis/ed_v1-brenton?at=1:1', { resume: 'note:1' });
  await opened();
  await page(0, 3, '1:1');
  await page(0, 3, '1:1');
  await waitFor(() => expect(view.getByTestId('reader-note-1')).toBeTruthy(), { timeout: 8000 });
  await view.unmountAsync();
});

test('a signed-out reader’s place is kept, and Home offers to go on (PAR-1, PAR-2)', async () => {
  const kv = memoryKv();
  const first = await boot('/read/bk_genesis/ed_v1-brenton', { kv });
  await opened();
  await page(0, 3, '1');
  await wait(500);
  await page(2, 3, '1:20');
  await wait(1500);
  await first.view.unmountAsync();
  await wait(300);
  const home = await boot('/', { kv });
  expect(await home.view.findByTestId('consumer-home-continue')).toBeTruthy();
  expect(home.view.getByText('Genesis 1')).toBeTruthy();
  await fireEventAsync.press(await home.view.findByTestId('consumer-home-continue-open'));
  expect(home.history.current()).toBe('/read/bk_genesis/ed_v1-brenton');
  await opened();
  await act(async () => { hostApi.onMessage!({ type: 'ready' }); });
  expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '1:20' });
  await home.view.unmountAsync();
});

test('Home shows today’s reading and opens it (PAR-3)', async () => {
  const today = copy(daily);
  Object.assign(today.item, { date: DAY, title: 'Genesis 2', document: { kind: 'tree', id: 'ed_v1-brenton#2' } });
  const { view, history } = await boot('/', { answers: { [await dailyPath()]: today } });
  expect(await view.findByTestId('consumer-home-reading')).toBeTruthy();
  expect(view.getByText('Genesis 2')).toBeTruthy();
  await fireEventAsync.press(view.getByTestId('consumer-home-reading-open'));
  expect(history.current()).toBe('/read/bk_genesis/ed_v1-brenton?at=2');
  await view.unmountAsync();
});

test('the last page leads on (PAR-4)', async () => {
  const { view, history } = await boot('/read/bk_genesis/ed_v1-brenton?at=2');
  await opened();
  await page(1, 2, '2');
  await waitFor(() => expect(view.getByTestId('reader-continue-button')).toBeTruthy(), { timeout: 8000 });
  await fireEventAsync.press(view.getByTestId('reader-continue-button'));
  expect(history.current()).not.toContain('at=2');
  await view.unmountAsync();
});

test('on the first page of a book Previous opens the one before it', async () => {
  const { view, history } = await boot('/read/bk_genesis/ed_v1-brenton?at=1');
  await opened();
  await page(0, 3, '1');
  await fireEventAsync.press(await view.findByLabelText('Previous: Genesis · Summary'));
  expect(history.current()).toBe('/read/bk_genesis/ed_v1-summary');
  await view.unmountAsync();
});

test('the first thing in the contents has nothing before it', async () => {
  const { view } = await boot('/read/bk_genesis/ed_v1-summary', { answers: {
    '/api/v1/content/works/bk_genesis/editions/ed_v1-summary/document': EC_ANSWERS[`${W}/document`] } });
  await opened();
  await page(0, 3, '1');
  await wait(300);
  expect(view.getByLabelText('Previous page').props.accessibilityState.disabled).toBe(true);
  await view.unmountAsync();
});

test('Previous on a Summa article opens the article before it, also across a question', async () => {
  const AQ_DIR = DIR.replace('ethiopiancanon', 'aquinas');
  const config = parseVerticalConfig({ ...require(`${AQ_DIR}/vertical.json`), theme: require(`${AQ_DIR}/theme.json`) });
  const summa = '/read/bk_summa-theologiae/ed_summa-theologiae-1920?unit=';
  const doc = (unit: string) => `/api/v1/content/works/bk_summa-theologiae/editions/ed_summa-theologiae-1920/document?unit=${unit}`;
  const anyDocument = EC_ANSWERS[`${W}/document`];
  const answers = { ...AQ_ANSWERS, '/api/v1/content/toc': require('./fixtures/aq-toc.json'),
    ...Object.fromEntries(['I.1', 'I.2', 'I.3'].map((q) => [`/api/v1/content/toc?node=${q}`, require(`./fixtures/aq-toc-node-${q}.json`)])),
    ...Object.fromEntries(['I.1.1', 'I.1.2', 'I.1.10', 'I.2.1'].map((u) => [doc(u), anyDocument])) };
  const a = await boot(`${summa}I.1.2`, { config, answers });
  await opened();
  await page(0, 3, '1');
  await fireEventAsync.press(await a.view.findByLabelText(/^Previous: .*q\. 1, a\. 1:/));
  expect(a.history.current()).toBe(`${summa}I.1.1`);
  await a.view.unmountAsync();
  // Question 1 has not been opened, so its articles are fetched first.
  const b = await boot(`${summa}I.2.1`, { config, answers });
  await opened();
  await page(0, 3, '1');
  await fireEventAsync.press(await b.view.findByLabelText(/^Previous: .*q\. 1, a\. 10:/));
  expect(b.history.current()).toBe(`${summa}I.1.10`);
  await b.view.unmountAsync();
});

test('a book opens when the account cannot be checked (PAR-21)', async () => {
  const { view } = await boot('/read/bk_genesis/ed_v1-brenton', { session: 'token', status: { '/api/user': 503 } });
  await opened();
  expect(hostApi.html).toContain('data-anchor="1:1"');
  await view.unmountAsync();
});

test('the website’s own pages keep their look: no menu button and no Listen strip', async () => {
  const { view } = await boot('/library');
  await wait(800);
  expect(view.queryByTestId('native-navigation-open')).toBeNull();
  expect(view.queryByTestId('listen-dock')).toBeNull();
  await view.unmountAsync();
});

test('with the switch off the website is as it was', async () => {
  const { view } = await boot('/', { on: false, kv: (() => { const kv = memoryKv(); kv.map.set(lastPlaceKey('ethiopiancanon'), JSON.stringify({ id: 'ed_v1-brenton#1', displayTitle: 'Genesis 1', kind: 'chapter', target: { workId: 'bk_genesis', editionId: 'ed_v1-brenton', chapterIndex: 0, path: '1' } })); return kv; })() });
  await view.findByTestId('consumer-home');
  await wait(800);
  expect(view.queryByTestId('consumer-home-continue')).toBeNull();
  expect(view.queryByTestId('consumer-home-reading')).toBeNull();
  await view.unmountAsync();
});

test('old paragraph links land on the paragraph’s present number', () => {
  const book = '/read/bk_abtilis/ed_v88-tattam-1848';
  expect(currentReaderAddress(book, '?at=p12&chapter=8')).toBe(`${book}?at=8%3A12`);
  expect(currentReaderAddress(book, '?at=p12')).toBeNull();
  expect(currentReaderAddress(book, '?at=8:12')).toBeNull();
  expect(currentReaderAddress('/read/bk_genesis/ed_v1-brenton', '?at=p12&chapter=8')).toBeNull();
});
