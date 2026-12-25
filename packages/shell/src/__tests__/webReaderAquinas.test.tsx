import { act, fireEventAsync, renderAsync, waitFor } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { dailyDateKey } from '@libraryofages/kit-core';
import { parseVerticalConfig } from '../config';
import { localZone } from '../content';
import { lastPlaceKey } from '../navigator/placeMemory';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import type { WebReader } from '../webReader';
import { AQ_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

jest.setTimeout(40000);
/** Learn Thomas Aquinas on the website with the app's own reader: the daily readings, their links and the daily email. */
const DIR = '../../../../apps/cte/verticals/aquinas';
const AQ = parseVerticalConfig({ ...require(`${DIR}/vertical.json`), theme: require(`${DIR}/theme.json`) });
const fixture = require('./fixtures/aq-daily.json');
const DAY = dailyDateKey(new Date());
const api = '/api/v1/content';
const zone = `timezone=${localZone()}`;
const offers = { 'catalogue:aquinas': fixture.offers['catalogue:aquinas'] };
const part = (kind: string, state = 'free') => ({ title: `Today’s ${kind}`, document: { kind, id: DAY }, reader_path: `/read-document/${kind}/${DAY}`,
  access: state === 'locked' ? { state, offerKey: 'catalogue:aquinas' } : { state } });
const email = { state: 'off', label: 'Daily email', body: 'Each morning in your inbox.', action: { label: 'Send me the daily email', devotional_email: true } };
const text = (kind: string, extra = {}) => ({ access: { state: 'free' }, offers: {}, document: { title: `Today’s ${kind}`, revisionId: `aq:${kind}`,
  chapters: [{ index: 0, title: `Today’s ${kind}`, blocks: [{ path: '1', markdown: 'Give thanks.' }], markdown: 'Give thanks.' }] }, ...extra });
const recording = (kind: string) => ({ offers: {}, playlist: { title: `Today’s ${kind}`, tracks: [{ id: `${kind}-0`, index: 0, title: `Today’s ${kind}`, durationSeconds: 60,
  audioSha256: 'a'.repeat(64), source: { kind: 'url', url: 'https://my.cleartexteditions.com/a.mp3' } }] } });

let n = 0;
async function boot(entry: string, { on = true, answers = {} as Record<string, unknown>, resume = null as string | null, learning = 'free', delivery = null as object | null, kv = memoryKv() } = {}) {
  hostApi.onMessage = null; hostApi.sent = []; hostApi.html = '';
  const history = memoryHistory(entry);
  const web = { unlock: jest.fn(), takeResume: jest.fn(() => { const r = resume; resume = null; return r; }) } satisfies WebReader;
  const engine = new FakeEngine();
  const sent: Array<{ url: string; method?: string; body: unknown }> = [];
  const all: Record<string, unknown> = { ...AQ_ANSWERS,
    [`${api}/daily?date=${DAY}&${zone}`]: { offers, item: { ...fixture.item, date: DAY, devotional: part('devotional'), learning: part('learning', learning) } },
    [`${api}/daily/archive?through=${DAY}&${zone}`]: { dates: [] } };
  for (const kind of ['devotional', 'learning']) {
    const at = `${api}/documents/${kind}/${DAY}`;
    all[`${at}?${zone}`] = text(kind, kind === 'devotional' && delivery ? { emailDelivery: delivery } : {});
    all[`${at}/annotations?${zone}`] = { revisionId: null, annotations: [], offers: {} };
    all[`${at}/audio?${zone}`] = recording(kind);
    all[`${at}/timing?track=0&${zone}`] = { timing: null };
  }
  const base = fixtureFetch({ ...all, ...answers });
  const host: ShellHost = { platform: 'web', appVersion: '1.0', kv, history, engineFactory: () => engine, hostComponent: FakeHost,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method && init.method !== 'GET') sent.push({ url: String(input).replace(/^https?:\/\/[^/]+/, ''), method: init.method, body: JSON.parse(String(init.body)) });
      return base(input, init);
    }) as typeof fetch,
    session: { get: async () => null, set: async () => {}, clear: async () => {} }, ...(on ? { webReader: web } : {}),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `web-aquinas-${++n}`) };
  const view = await renderAsync(<ShellApp config={AQ} host={host} />);
  return { view, history, web, engine, sent };
}
const page = () => act(async () => {
  hostApi.onMessage!({ type: 'ready' });
  hostApi.onMessage!({ type: 'page', page: 0, count: 1, offsetPct: 0, anchor: '1', user: true });
});
const opened = () => waitFor(() => expect(hostApi.onMessage).not.toBeNull(), { timeout: 8000 });

test('Read on Today opens the devotional here, and Back returns to that day', async () => {
  const { view, history } = await boot(`/daily?day=${DAY}&part=devotional`);
  await fireEventAsync.press(await view.findByTestId('today-read'));
  expect(history.current()).toBe(`/read-document/devotional/${DAY}`);
  await opened(); await page();
  await fireEventAsync.press(view.getByLabelText('Reading controls'));
  await fireEventAsync.press(await view.findByTestId('reader-back'));
  expect(history.current()).toBe(`/daily?day=${DAY}&part=devotional`);
  await view.unmountAsync();
});

test('Listen on Today plays the reading here and opens it, with one Listen control', async () => {
  const { view, history, engine } = await boot(`/daily?day=${DAY}&part=learning`);
  await fireEventAsync.press(await view.findByTestId('today-listen'));
  await waitFor(() => expect(engine.st.playing).toBe(true), { timeout: 8000 });
  expect(history.current()).toBe(`/read-document/learning/${DAY}`);
  await opened(); await page();
  expect(view.queryAllByTestId('listen-dock')).toHaveLength(0);
  await view.unmountAsync();
});

test('a locked reading opens the unlock page, comes back to the reading, and “Not now” to Today', async () => {
  const { view, web, engine } = await boot(`/daily?day=${DAY}&part=learning`, { learning: 'locked' });
  await fireEventAsync.press(await view.findByTestId('today-listen'));
  expect(web.unlock).toHaveBeenLastCalledWith({ path: `/read-document/learning/${DAY}`, intent: 'listen', dismiss: `/daily?day=${DAY}&part=learning` });
  await fireEventAsync.press(view.getByTestId('today-read'));
  expect(web.unlock).toHaveBeenLastCalledWith({ path: `/read-document/learning/${DAY}`, intent: 'read', dismiss: `/daily?day=${DAY}&part=learning` });
  expect(engine.loads).toHaveLength(0);
  await view.unmountAsync();
});

test('an email’s Listen link starts the recording; Back leads to that day', async () => {
  const { view, history, engine } = await boot(`/read-document/learning/${DAY}`, { resume: 'listen' });
  await opened(); await page();
  await waitFor(() => expect(engine.st.playing).toBe(true), { timeout: 8000 });
  await fireEventAsync.press(view.getByLabelText('Reading controls'));
  await fireEventAsync.press(await view.findByTestId('reader-back'));
  expect(history.current()).toBe(`/daily?day=${DAY}&part=learning`);
  await view.unmountAsync();
});

test('the daily email can be switched on from the devotional, as in the older reader', async () => {
  const on = { ...email, state: 'on', body: 'You get the daily email.', action: { label: 'Stop the daily email', devotional_email: false } };
  const { view, sent } = await boot(`/read-document/devotional/${DAY}`, { delivery: email, answers: { '/api/aq/me/preferences': { data: { email_delivery: on } } } });
  await opened(); await page();
  await fireEventAsync.press(view.getByLabelText('Daily devotional email'));
  expect(view.getByText('Each morning in your inbox.')).toBeTruthy();
  await fireEventAsync.press(view.getByText('Send me the daily email'));
  expect(await view.findByText('You get the daily email.')).toBeTruthy();
  expect(sent).toEqual([{ url: '/api/aq/me/preferences', method: 'PUT', body: { devotional_email: true } }]);
  await view.unmountAsync();
});

test('a locked daily email opens the unlock page and shows again afterwards; Daily Learning has none', async () => {
  const locked = { ...email, state: 'locked', action: null };
  const a = await boot(`/read-document/devotional/${DAY}`, { delivery: locked });
  await opened(); await page();
  await fireEventAsync.press(a.view.getByLabelText('Daily devotional email'));
  await fireEventAsync.press(a.view.getByText('Unlock daily email'));
  expect(a.web.unlock).toHaveBeenCalledWith(expect.objectContaining({ intent: 'email' }));
  await a.view.unmountAsync();
  const b = await boot(`/read-document/devotional/${DAY}`, { delivery: email, resume: 'email' });
  await opened(); await page();
  expect(await b.view.findByText('Each morning in your inbox.')).toBeTruthy();
  await b.view.unmountAsync();
  const c = await boot(`/read-document/learning/${DAY}`, { delivery: email });
  await opened(); await page();
  expect(c.view.queryByLabelText('Daily devotional email')).toBeNull();
  await c.view.unmountAsync();
});

test('Home offers to go on with the last article, at its saved page', async () => {
  const kv = memoryKv();
  await kv.set(lastPlaceKey('aquinas'), JSON.stringify({ id: 'I.2.3', displayTitle: 'ST I, q. 2, a. 3', kind: 'article',
    target: { workId: 'bk_summa-theologiae', editionId: 'ed_summa-theologiae-1920', unit: 'I.2', chapterIndex: 0, path: 'I.2.3' } }));
  const { view, history } = await boot('/', { kv });
  await fireEventAsync.press(await view.findByTestId('consumer-home-continue-open'));
  expect(history.current()).toMatch(/^\/read\/bk_summa-theologiae\/ed_summa-theologiae-1920\?.*unit=I\.2\.3/);
  await view.unmountAsync();
  const off = await boot('/', { kv, on: false });
  await off.view.findByTestId('consumer-home');
  expect(off.view.queryByTestId('consumer-home-continue')).toBeNull();
  await off.view.unmountAsync();
});

const BIBLE = '/read/bk_dr1899-gen/ed_dr1899-genesis';
const bible = (() => {
  const at = `${api}/works/bk_dr1899-gen`, edition = `${at}/editions/ed_dr1899-genesis`;
  return {
    [at]: { offers: {}, work: { id: 'bk_dr1899-gen', title: 'Genesis', defaultEditionId: 'ed_dr1899-genesis', editions: [{ id: 'ed_dr1899-genesis', label: 'Douay-Rheims', kind: 'text', revisionId: 'g' }] } },
    [`${edition}/document`]: text('Genesis'), [`${edition}/annotations`]: { revisionId: null, annotations: [], offers: {} },
    [`${edition}/audio`]: recording('Genesis'), [`${edition}/timing?track=0`]: { timing: null },
  };
})();

test('Listen on Home’s Catholic Bible starts the recording here', async () => {
  const { view, history, engine } = await boot('/', { answers: bible });
  await fireEventAsync.press(await view.findByTestId('bible-listen'));
  await waitFor(() => expect(engine.st.playing).toBe(true), { timeout: 4000 });
  expect(history.current()).toContain(BIBLE);
  await view.unmountAsync();
});

test('a Bible Listen link starts without waiting for contents that never hold it, and never pauses the listener', async () => {
  const { view, engine } = await boot(`${BIBLE}?listen=1`, { answers: bible, resume: 'listen' });
  await opened(); await page();
  await waitFor(() => expect(engine.st.playing).toBe(true), { timeout: 3000 });
  await act(async () => { await new Promise((r) => setTimeout(r, 5500)); });
  expect(engine.st.playing).toBe(true);
  await view.unmountAsync();
});
