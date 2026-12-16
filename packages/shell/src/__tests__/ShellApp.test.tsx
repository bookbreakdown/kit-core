import { act, fireEvent, fireEventAsync, renderAsync, waitFor, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { chapterFromBlocks, dailyDateKey } from '@libraryofages/kit-core';
import { parseVerticalConfig, type VerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { AQ_ANSWERS, EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

// Resolve React Native's lazy component exports during suite setup. On a cold
// Jest cache, first access transforms the native renderer and animation modules.
void [Pressable, ScrollView, Text, View];

/**
 * One-app G5 chunk 5.1 proof: the shell boots two verticals from config alone (EC and Aquinas fixtures) and renders
 * exactly the tabs and home sections each configures, from the content API's real answers (captured from the dev API).
 */
const EC = parseVerticalConfig(require('./fixtures/ec.vertical.json'));
const AQ = parseVerticalConfig(require('./fixtures/aquinas.vertical.json'));
let seq = 0;

async function boot(config: VerticalConfig, answers: Record<string, unknown>,
  entry: string | ReturnType<typeof memoryHistory> = '/', platform: ShellHost['platform'] = 'android') {
  const history = typeof entry === 'string' ? memoryHistory(entry) : entry;
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const engine = new FakeEngine();
  const kv = memoryKv();
  const host: ShellHost = {
    platform, appVersion: '0.1.0', kv,
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    history, engineFactory: () => engine, hostComponent: FakeHost, fetch: fixtureFetch(answers, calls),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `shell-test-${++seq}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, calls, engine };
}

beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.html = ''; });

const tabsOf = (view: Awaited<ReturnType<typeof renderAsync>>) => within(view.getByTestId('shell-tabs')).getAllByRole('tab').map((t) => t.props.testID);

test('EC fixture: its four tabs and its three home sections render, in its order, from the content API', async () => {
  const { view, calls } = await boot(EC, EC_ANSWERS);
  expect(view.getByTestId('shell-work-bk_genesis')).toBeTruthy();
  expect(view.getByTestId('shell-ethiopiancanon')).toBeTruthy();
  expect(tabsOf(view)).toEqual(['shell-tab-home', 'shell-tab-library', 'shell-tab-courses', 'shell-tab-account']);
  const home = view.getByTestId('shell-screen-home');
  expect(within(home).getAllByTestId(/^shell-section-/).map((section) => section.props.testID))
    .toEqual(['shell-section-listenHero', 'shell-section-library', 'shell-section-courses']);
  expect(within(home).queryByTestId('shell-section-daily')).toBeNull();
  // The hero is the catalogue's first work, read from its own work answer.
  expect(within(view.getByTestId('shell-section-listenHero')).getByText('Genesis')).toBeTruthy();
  // Courses are not served by the content API yet: the section says so in the server's words, it does not crash.
  expect(view.getByTestId('shell-courses-message').props.children).toBe('Not found.');
  // Every content request names the app.
  const content = calls.filter((c) => c.url.includes('/api/v1/content/'));
  expect(content.length).toBeGreaterThan(0);
  expect(content.every((c) => c.headers['X-App'] === 'ethiopiancanon')).toBe(true);
});

test('Aquinas fixture: its tabs and its Today + Library home render; no Listen hero, no Courses section on home', async () => {
  const { view, calls } = await boot(AQ, AQ_ANSWERS);
  await waitFor(() => expect(view.getByTestId('shell-work-bk_summa-theologiae')).toBeTruthy());
  expect(tabsOf(view)).toEqual(['shell-tab-home', 'shell-tab-library', 'shell-tab-courses', 'shell-tab-account']);
  const home = view.getByTestId('shell-screen-home');
  expect(within(home).getByTestId('shell-section-daily')).toBeTruthy();
  expect(within(home).getByTestId('shell-section-library')).toBeTruthy();
  expect(within(home).queryByTestId('shell-section-listenHero')).toBeNull();
  expect(within(home).queryByTestId('shell-section-courses')).toBeNull();
  expect(within(home).getByText('Learn Thomas Aquinas')).toBeTruthy();
  // Today asks for the reader's own calendar day; the server picks the item.
  await waitFor(() => expect(calls.some((c) => /\/api\/v1\/content\/daily\?date=\d{4}-\d{2}-\d{2}$/.test(c.url))).toBe(true));
  await waitFor(() => expect(view.getByTestId('shell-daily-message').props.children).toBe("Today's reading is not served yet."));
  expect(calls.filter((c) => c.url.includes('/api/v1/content/')).every((c) => c.headers['X-App'] === 'aquinas')).toBe(true);
});

test('tabs navigate by route; the account tab is the shared sign-in (no Google button: no id configured)', async () => {
  const { view, history } = await boot(AQ, AQ_ANSWERS);
  await waitFor(() => expect(view.getByTestId('shell-tab-library')).toBeTruthy());
  fireEvent.press(view.getByTestId('shell-tab-library'));
  await waitFor(() => expect(view.getByTestId('shell-screen-library')).toBeTruthy());
  expect(history.current()).toBe('/library');
  fireEvent.press(view.getByTestId('shell-tab-account'));
  await waitFor(() => expect(view.getByTestId('shell-screen-account')).toBeTruthy());
  expect(history.current()).toBe('/account');
  expect(view.queryByText(/Google/)).toBeNull();
});

test('Canon opens with one row per book, groups volumes and surfaces a single-volume summary', async () => {
  const config = parseVerticalConfig({ ...EC, copy: { libraryTitle: 'Canon' }, shell: { tabs: ['library', 'account'], home: [] } });
  const catalogue = {
    vertical: 'ethiopiancanon',
    works: [{ id: 'bk_genesis', title: 'Genesis' }, { id: 'bk_1-samuel', title: '1 Samuel' }, { id: 'bk_2-samuel', title: '2 Samuel' }],
    sections: [
      { id: 'volumes-1-5', title: 'The Pentateuch', groups: [{ id: 'canon-book-1', title: 'Genesis', workIds: ['bk_genesis'] }] },
      { id: 'history', title: 'History', groups: [{ id: 'canon-book-9', title: 'Samuel', workIds: ['bk_1-samuel', 'bk_2-samuel'] }] },
    ],
  };
  const { view, history } = await boot(config, { ...EC_ANSWERS, '/api/v1/content/catalogue': catalogue });
  const library = view.getByTestId('shell-screen-library');
  await waitFor(() => expect(within(library).getByText('Samuel')).toBeTruthy());
  expect(within(library).queryByText('1 Samuel')).toBeNull();
  fireEvent.changeText(view.getByLabelText('Find a book'), '2 Samuel');
  expect(history.current()).toBe('/library?q=2%20Samuel');
  expect(within(library).queryByText('Genesis')).toBeNull();
  fireEvent.press(view.getByTestId('shell-collection-canon-book-9'));
  expect(history.current()).toBe('/collections/canon-book-9');
  await waitFor(() => expect(view.getByText('2 Samuel')).toBeTruthy());
  expect(view.getByText('1 Samuel')).toBeTruthy();
  act(() => { history.back(); });
  await waitFor(() => expect(view.getByLabelText('Find a book').props.value).toBe('2 Samuel'));
  fireEvent.changeText(view.getByLabelText('Find a book'), 'missing book');
  expect(view.getByText('No matches found.')).toBeTruthy();
  fireEvent.press(view.getByRole('button', { name: 'Clear search' }));
  await waitFor(() => expect(view.getByTestId('shell-collection-canon-book-1')).toBeTruthy());
  fireEvent.press(view.getByTestId('shell-collection-canon-book-1'));
  expect(history.current()).toBe('/collections/canon-book-1');
  await waitFor(() => expect(view.getByTestId('shell-work-summary')).toBeTruthy());
  expect(view.queryByTestId('shell-download-ed_v1-brenton')).toBeNull();
  fireEvent.press(view.getByTestId('shell-work-editions'));
  expect(view.getByTestId('shell-download-ed_v1-brenton')).toBeTruthy();
});

test.each(['listening', 'direct'] as const)('the browser Canon breadcrumb opens the list from Samuel (%s entry)', async (entry) => {
  const collection = '/collections/canon-book-9';
  const history = memoryHistory(entry === 'listening' ? '/listening?collection=canon-book-9' : collection);
  if (entry === 'listening') history.push(collection);
  const { consumer } = require('../../../../apps/cte/verticals/ethiopiancanon/vertical.json');
  const config = parseVerticalConfig({ ...EC, consumer, copy: { libraryTitle: 'Canon' } });
  const { view } = await boot(config, { ...EC_ANSWERS, '/api/v1/content/catalogue': {
    vertical: 'ethiopiancanon', works: [{ id: 'bk_1-samuel', title: '1 Samuel' }, { id: 'bk_2-samuel', title: '2 Samuel' }],
    sections: [{ id: 'history', title: 'History', groups: [{ id: 'canon-book-9', title: 'Samuel', workIds: ['bk_1-samuel', 'bk_2-samuel'] }] }],
  } }, history, 'web');
  await view.findByTestId('shell-work-bk_2-samuel');
  await fireEventAsync.press(within(view.getByTestId('shell-screen-collection')).getByRole('button', { name: 'Canon' }));
  expect(history.current()).toBe('/library');
  expect(view.getByTestId('shell-screen-library')).toBeTruthy();
  act(() => { history.back(); });
  expect(history.current()).toBe(collection);
});

test('a direct Summa part link leads to questions, then to separately addressed reader articles', async () => {
  const title = 'Article 3. Whether God exists?';
  const sum = AQ_ANSWERS['/api/v1/content/works/bk_summa-theologiae'] as { work: object };
  const { view, history, calls } = await boot(AQ, { ...AQ_ANSWERS,
    '/api/v1/content/works/bk_summa-theologiae?unit=I.2': { ...sum, units: [
      { path: 'I.2', title: 'The existence of God', children: [{ path: 'I.2.3', title, children: [] }] },
    ] },
  }, '/works/bk_summa-theologiae?unit=I&q=I.2');
  await waitFor(() => expect(view.getByTestId('shell-unit-I.2')).toBeTruthy());
  expect(view.getByLabelText('Find in contents').props.value).toBe('I.2');
  expect(view.queryByTestId('shell-unit-I.20')).toBeNull();
  expect(calls.some((call) => call.url.endsWith('?unit=I'))).toBe(false);
  fireEvent.press(view.getByTestId('shell-unit-I.2'));
  expect(history.current()).toBe('/works/bk_summa-theologiae?unit=I.2');
  await waitFor(() => expect(view.getByText(title)).toBeTruthy());
  fireEvent.press(view.getByTestId('shell-unit-I.2.3'));
  expect(history.current()).toBe('/read/bk_summa-theologiae/ed_summa-theologiae-1920?unit=I.2.3');
  await waitFor(() => expect(calls.some((call) => call.url.endsWith('/document?unit=I.2.3'))).toBe(true));
});

test('a source annotation opens an exact Summa unit and Back restores the original anchored route', async () => {
  const route = '/read/bk_summa-theologiae/ed_summa-theologiae-1920';
  const sourceRoute = route + '?at=I.2.1.2&unit=I.2.1';
  const destination = route + '?unit=I.2.3';
  const api = '/api/v1/content/works/bk_summa-theologiae/editions/ed_summa-theologiae-1920';
  const makeDocument = (unit: string, title: string) => ({
    title, revisionId: unit, finishChapterIndex: null, chapters: [chapterFromBlocks(0, title, [
      { markdown: '### ' + title, path: unit },
      { markdown: 'A paragraph that cites a source.', path: unit + '.2' },
    ])],
  });
  const original = makeDocument('I.2.1', 'Article 1. Whether the existence of God is self-evident?');
  const article = makeDocument('I.2.3', 'Article 3. Whether God exists?');
  const primary = 'https://www.newadvent.org/summa/1002.htm#article3';
  const notes = {
    revisionId: original.revisionId,
    annotations: [{
      id: 'sources', category: 'sources', title: 'Sources', body: null, audioUrl: null, access: { state: 'free' },
      anchor: { editionRevisionId: original.revisionId, path: 'I.2.1.2' },
      links: [{ label: 'Summa Theologiae I, q. 2, a. 3', href: destination }, { label: 'New Advent', href: primary }],
    }],
  };
  const { view, history } = await boot(AQ, {
    ...AQ_ANSWERS,
    [api + '/document?unit=I.2.1']: { document: original },
    [api + '/annotations?unit=I.2.1']: notes,
    [api + '/document?unit=I.2.3']: { document: article },
  }, sourceRoute);
  await view.findByTestId('shell-screen-reader');
  act(() => { hostApi.onMessage!({ type: 'ready' }); });
  await waitFor(() => expect(hostApi.sent).toContainEqual(expect.objectContaining({ cmd: 'marks',
    marks: [expect.objectContaining({ id: 'sources', path: 'I.2.1.2' })] })));
  act(() => { hostApi.onMessage!({ type: 'page', page: 1, count: 2, offsetPct: 50, anchor: 'I.2.1.2' }); });
  act(() => { hostApi.onMessage!({ type: 'note', id: 'sources' }); });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  try {
    await fireEventAsync.press(view.getByRole('link', { name: 'New Advent' }));
    expect(open).toHaveBeenCalledWith(primary);
    expect(history.current()).toBe(sourceRoute);
    expect(view.getByTestId('reader-note-sources')).toBeTruthy();
  } finally {
    open.mockRestore();
  }
  await fireEventAsync.press(view.getByRole('link', { name: 'Summa Theologiae I, q. 2, a. 3' }));
  expect(history.stack()).toEqual([sourceRoute, destination]);
  await waitFor(() => expect(hostApi.html).toContain(article.title));
  act(() => { hostApi.onMessage!({ type: 'tap', zone: 'center' }); });
  await fireEventAsync.press(view.getByTestId('reader-back'));
  expect(history.current()).toBe(sourceRoute);
  await waitFor(() => expect(hostApi.html).toContain(original.title));
  hostApi.sent = [];
  act(() => {
    hostApi.onMessage!({ type: 'ready' });
    hostApi.onMessage!({ type: 'page', page: 0, count: 2, offsetPct: 0, anchor: 'I.2.1' });
  });
  expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: 'I.2.1.2' });
});

test('a work opens its title page with every edition; an edition opens in the shared reader with the real text', async () => {
  const { view, history } = await boot(EC, EC_ANSWERS);
  await waitFor(() => expect(view.getByTestId('shell-work-bk_genesis')).toBeTruthy());
  fireEvent.press(view.getByTestId('shell-work-bk_genesis'));
  await waitFor(() => expect(view.getByTestId('shell-screen-work')).toBeTruthy());
  expect(history.current()).toBe('/works/bk_genesis');
  const editions = (EC_ANSWERS['/api/v1/content/works/bk_genesis'] as { work: { editions: Array<{ id: string }> } }).work.editions;
  for (const e of editions) expect(view.getByTestId(`shell-edition-${e.id}`)).toBeTruthy();
  expect(view.getByTestId('shell-download-ed_v1-brenton')).toBeTruthy(); // downloads on in this vertical
  fireEvent.press(view.getByTestId('shell-edition-open-ed_v1-brenton'));
  await waitFor(() => expect(view.getByTestId('shell-screen-reader')).toBeTruthy());
  expect(history.current()).toBe('/read/bk_genesis/ed_v1-brenton');
  expect(view.queryByTestId('shell-tabs')).toBeNull(); // the text owns the screen
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  act(() => { hostApi.onMessage!({ type: 'ready' } as never); });
  // The reader was handed the real Genesis 1, verse numbers on (config `verseNumbers`), and the real notes as marks (config `annotations`).
  expect(hostApi.html).toContain('In the beginning God made the heaven and the earth.');
  expect(hostApi.html).toContain('data-anchor="1:26"');
  await waitFor(() => expect(hostApi.sent).toContainEqual(expect.objectContaining({ cmd: 'marks', marks: expect.arrayContaining([expect.objectContaining({ id: '1', path: '1:1' })]) })));
});

test('a deep link to a verse opens the reader at that verse (it survives a refresh)', async () => {
  const { view, history } = await boot(EC, EC_ANSWERS, '/read/bk_genesis/ed_v1-brenton?at=2:4');
  await waitFor(() => expect(view.getByTestId('shell-screen-reader')).toBeTruthy());
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  act(() => { hostApi.onMessage!({ type: 'ready' } as never); });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  act(() => { hostApi.onMessage!({ type: 'page', page: 0, count: 8, offsetPct: 0, anchor: '1' }); });
  // 2:4 is in chapter 2: the reader loads that chapter, and once its page is ready it turns to the verse.
  await waitFor(() => expect(JSON.stringify(hostApi.sent) + hostApi.html).toMatch(/data-anchor=\\?"2:4\\?"/));
  act(() => { hostApi.onMessage!({ type: 'ready' }); });
  await waitFor(() => expect(hostApi.sent).toContainEqual({ cmd: 'goToAnchor', path: '2:4' }));
  // The page the reader lands on is written back to the address (replace, so Back still leaves the book).
  act(() => { hostApi.onMessage!({ type: 'page', page: 1, count: 6, offsetPct: 20, anchor: '2:4' }); });
  expect(history.current()).toBe('/read/bk_genesis/ed_v1-brenton?at=2:4');
  // Reading on: each page the reader turns to is written back to the address (replace, so Back still leaves the book).
  act(() => { hostApi.onMessage!({ type: 'page', page: 2, count: 6, offsetPct: 40, anchor: '2:9', user: true }); });
  await waitFor(() => expect(history.current()).toBe('/read/bk_genesis/ed_v1-brenton?at=2%3A9'));
  expect(history.stack()).toHaveLength(1);
});

test('an unknown path lands on the first tab, never a blank screen', async () => {
  const { view, history } = await boot(EC, EC_ANSWERS, '/nowhere/at/all');
  await waitFor(() => expect(view.getByTestId('shell-screen-home')).toBeTruthy());
  expect(history.current()).toBe('/home');
});

test.each([
  [EC, 'android', 'goog_fixture', 'ec-play', '/api/ec/purchases/sync'],
  [AQ, 'android', 'goog_aq_fixture', 'aq-play', '/api/aq/purchases/sync'],
  [AQ, 'ios', 'appl_fixture', 'aq-ios', '/api/aq/purchases/sync'],
] as const)('Account buys and restores through the signed-in store and refreshes the server offer', async (config, platform, key, sku, path) => {
  const user = { id: 9, name: 'Fixture Reader', email: 'reader@example.test', billing_customer_id: 'fixture-reader' };
  const product = { identifier: sku, priceString: '$9.99' };
  const store = {
    identify: jest.fn(async (_key: string, _id: string) => {}),
    product: jest.fn(async (_sku: string) => product),
    purchase: jest.fn(async () => 'completed' as const),
    restore: jest.fn(async () => {}),
  };
  const requests: unknown[] = [];
  let owned = false;
  const answers = {
    '/api/app/config': { data: { revenuecat: { public_sdk_key: key } } },
    '/api/user': { data: user },
  };
  const host: ShellHost = {
    platform, appVersion: '1.0', kv: memoryKv(), history: memoryHistory('/account'), nativeStore: store,
    session: { get: async () => 'fixture-token', set: async () => {}, clear: async () => {} },
    engineFactory: () => new FakeEngine(),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `shell-test-${++seq}`),
    fetch: async (input, init) => {
      const route = new URL(String(input)).pathname;
      if (route === '/api/v1/content/offer') {
        return new Response(JSON.stringify({ owned, offer: { product_key: `catalogue:${config.key}`, title: 'Unlock your library',
          body: 'One purchase', store_product_ids: { play: platform === 'android' ? sku : null, app_store: platform === 'ios' ? sku : null } } }));
      }
      if (route === path) {
        requests.push({ body: JSON.parse(String(init?.body)), headers: init?.headers });
        owned = true;
        return new Response(JSON.stringify({ data: { confirmed: true, message: 'Your fixture unlock is active.' } }));
      }
      return fixtureFetch(answers)(input, init);
    },
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  const buy = await view.findByTestId('shell-store-buy');
  await fireEventAsync.press(buy);
  await view.findByText('Your fixture unlock is active.');
  await waitFor(() => expect(view.queryByTestId('shell-store-buy')).toBeNull());
  expect(store.product).toHaveBeenCalledWith(sku);
  expect(store.purchase).toHaveBeenCalledWith(product);
  expect(store.identify).toHaveBeenCalledWith(key, user.billing_customer_id);

  await fireEventAsync.press(view.getByTestId('shell-store-restore'));
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(store.restore).toHaveBeenCalledTimes(1);
  const headers = expect.objectContaining({ Authorization: 'Bearer fixture-token', 'X-App': config.key, 'X-App-Platform': platform });
  expect(requests).toEqual([{ body: { store_product_id: sku }, headers }, { body: {}, headers }]);
});

test('native CTE home keeps account and deep links and opens the configured Genesis edition', async () => {
  const raw = require('../../../../apps/cte/verticals/ethiopiancanon/vertical.json');
  const config = parseVerticalConfig({ ...raw, theme: require('../../../../apps/cte/verticals/ethiopiancanon/theme.json') });
  const { view, history } = await boot(config, EC_ANSWERS);
  expect(view.getByText('Discover the Ethiopian Bible.')).toBeTruthy();
  expect(tabsOf(view)).toEqual(['shell-tab-home', 'shell-tab-library', 'shell-tab-courses', 'shell-tab-account']);
  fireEvent.press(view.getByTestId('native-home-primary'));
  expect(history.current()).toBe('/read/bk_genesis/ed_v1-brenton');
  act(() => { history.back(); });
  await waitFor(() => expect(view.getByTestId('native-home')).toBeTruthy());
  await view.unmountAsync();
  const deep = await boot(config, EC_ANSWERS, '/library?q=Genesis');
  await waitFor(() => expect(deep.view.getByTestId('shell-screen-library')).toBeTruthy());
  expect(deep.view.queryByTestId('native-home')).toBeNull();
});

test('native Aquinas home shows the devotional and learning as distinct links in calendar order', async () => {
  const raw = require('../../../../apps/cte/verticals/aquinas/vertical.json');
  const config = parseVerticalConfig({ ...raw, theme: require('../../../../apps/cte/verticals/aquinas/theme.json') });
  const date = dailyDateKey(new Date());
  const item = {
    date, key: 'advent-11', title: 'The one Paul names',
    document: { kind: 'daily', id: date },
    devotional: {
      title: 'The one Paul names', reader_path: '/read-document/devotional/advent-11', access: { state: 'free' },
    },
    learning: {
      title: 'Who lives the human life of Christ?', reader_path: '/read-document/learning/advent-11', access: { state: 'preview' },
    },
  };
  const { view, history } = await boot(config, {
    ...AQ_ANSWERS, ['/api/v1/content/daily?date=' + date + '&timezone=' + encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)]: { item, offers: {} },
  });
  const daily = await view.findByTestId('native-home-daily');
  expect(within(daily).getAllByRole('link').map((link) => link.props.testID)).toEqual([
    'native-home-daily-learning', 'native-home-daily-devotional',
  ]);
  fireEvent.press(view.getByTestId('native-home-daily-learning'));
  expect(history.current()).toBe('/read-document/learning/advent-11');
  act(() => { history.back(); });
  fireEvent.press(await view.findByTestId('native-home-daily-devotional'));
  expect(history.current()).toBe('/read-document/devotional/advent-11');
});

test('native Canon menu opens preferences and jumps directly from Home into the book reader', async () => {
  const raw = require('../../../../apps/cte/verticals/ethiopiancanon/vertical.json');
  const config = parseVerticalConfig({ ...raw, theme: require('../../../../apps/cte/verticals/ethiopiancanon/theme.json') });
  const { view, history } = await boot(config, EC_ANSWERS);
  await fireEventAsync.press(view.getByLabelText('Open navigation menu'));
  const menu = await view.findByTestId('native-navigation-menu');
  await fireEventAsync.press(within(menu).getByText('Listening preferences'));
  expect(within(menu).getByLabelText('Skip summaries')).toBeTruthy();
  expect(history.current()).toBe('/');
  await fireEventAsync.press(within(menu).getByTestId('native-navigation-tab-catalogue'));
  await fireEventAsync.press(await within(menu).findByTestId('native-navigation-work-bk_genesis'));
  await waitFor(() => expect(history.current()).toBe('/read/bk_genesis/ed_v1-brenton'));
  expect(view.queryByTestId('shell-screen-work')).toBeNull();
  const reader = await view.findByTestId('shell-screen-reader');
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  act(() => { hostApi.onMessage!({ type: 'tap', zone: 'center' }); });
  await fireEventAsync.press(within(reader).getByTestId('reader-action-menu'));
  expect(await view.findByTestId('native-navigation-menu')).toBeTruthy();
  await view.unmountAsync();
});
