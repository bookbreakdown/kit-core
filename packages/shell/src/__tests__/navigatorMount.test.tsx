import { act, fireEvent, fireEventAsync, renderAsync, waitFor, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { parseVerticalConfig, type VerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { switchStorageKey } from '../navigator/switches';
import { EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

void [Pressable, ScrollView, Text, View];

/**
 * Chunk 8: the tree navigator mounted in the shell. It replaces the old menu only for an app whose config has the
 * `consumer.navigator` block AND whose API answers `/toc`; everything else keeps the old menu.
 */
const EC_DIR = '../../../../apps/cte/verticals/ethiopiancanon';
const ecRaw = require(`${EC_DIR}/vertical.json`);
const ecTheme = require(`${EC_DIR}/theme.json`);
const EC_NAV = parseVerticalConfig({ ...ecRaw, theme: ecTheme });
const { navigator: _omit, ...consumerWithout } = ecRaw.consumer;
const EC_OLD = parseVerticalConfig({ ...ecRaw, consumer: consumerWithout, theme: ecTheme });
const WITH_TOC = { ...EC_ANSWERS, '/api/v1/content/toc': require('./fixtures/ec-toc.json') };
let seq = 0;

async function boot(config: VerticalConfig, answers: Record<string, unknown>, entry = '/', kv = memoryKv()) {
  const history = memoryHistory(entry);
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const engine = new FakeEngine();
  const host: ShellHost = {
    platform: 'android', appVersion: '0.1.0', kv,
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    history, engineFactory: () => engine, hostComponent: FakeHost, fetch: fixtureFetch(answers, calls),
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `navigator-test-${++seq}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, calls, kv };
}

beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.html = ''; });

test('the parsed EC config carries the navigator block with both switches', () => {
  expect(EC_NAV.consumer?.navigator).toMatchObject({
    enabled: true, continuousPlay: true, readerPlayer: true,
    switches: [{ id: 'summaries', skipsFlag: 'summary', default: false }, { id: 'extended', skipsFlag: 'shared66', includesFlag: 'extendedOnly', default: false }],
  });
  expect(EC_OLD.consumer?.navigator).toBeUndefined();
});

test('with /toc answering, ☰ on Home opens the tree navigator; a book drills, an item opens the reader; the app bar stays', async () => {
  const { view, history, calls } = await boot(EC_NAV, WITH_TOC);
  await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/v1/content/toc'))).toBe(true));
  await fireEventAsync.press(view.getByLabelText('Open navigation menu'));
  const menu = await view.findByTestId('navigator-menu');
  expect(view.queryByTestId('native-navigation-menu')).toBeNull();
  expect(within(menu).getByTestId('navigator-title').props.children).toBe('The 81 books');
  await fireEventAsync.press(within(menu).getByTestId('navigator-row-canon-book-1'));
  expect(history.current()).toBe('/');
  expect(view.getByTestId('navigator-menu')).toBeTruthy();
  await fireEventAsync.press(within(menu).getByTestId('navigator-row-ed_v1-brenton#2'));
  await waitFor(() => expect(history.current()).toBe('/read/bk_genesis/ed_v1-brenton?at=2'));
  expect(view.queryByTestId('navigator-menu')).toBeNull();
  // In the reader, the menu opens at the place being read.
  await view.findByTestId('shell-screen-reader');
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  act(() => { hostApi.onMessage!({ type: 'tap', zone: 'center' }); });
  await fireEventAsync.press(within(view.getByTestId('shell-screen-reader')).getByTestId('reader-action-menu'));
  const again = await view.findByTestId('navigator-menu');
  expect(within(again).getByTestId('navigator-title').props.children).toBe('Genesis');
  expect(within(again).getByTestId('navigator-now-ed_v1-brenton#2')).toBeTruthy();
  // Closing leaves the screen as it was: the reader and its bar are still there.
  await fireEventAsync.press(within(again).getByTestId('navigator-close'));
  expect(view.queryByTestId('navigator-menu')).toBeNull();
  expect(within(view.getByTestId('shell-screen-reader')).getByTestId('reader-action-menu')).toBeTruthy();
  await view.unmountAsync();
});

test('the Canon tab opens the navigator instead of its own list; switches are stored per app under their keys', async () => {
  const { view, kv } = await boot(EC_NAV, WITH_TOC, '/library');
  const page = await view.findByTestId('shell-screen-library');
  await waitFor(() => expect(within(page).getByText('Open the table of contents')).toBeTruthy());
  expect(within(page).queryByTestId('native-navigation-catalogue')).toBeNull();
  await fireEventAsync.press(within(page).getByText('Open the table of contents'));
  const menu = await view.findByTestId('navigator-menu');
  await act(async () => { fireEvent(within(menu).getByTestId('navigator-switch-summaries'), 'valueChange', true); });
  await act(async () => { fireEvent(within(menu).getByTestId('navigator-switch-extended'), 'valueChange', true); });
  expect(kv.map.get(switchStorageKey('ethiopiancanon', 'summaries'))).toBe('1');
  expect(kv.map.get('ethiopiancanon:listening:skip-summaries')).toBe('1');
  expect(kv.map.get('ethiopiancanon:listening:extended-only')).toBe('1');
  await view.unmountAsync();
});

test('stored switches are read back when the menu opens', async () => {
  const kv = memoryKv();
  kv.map.set('ethiopiancanon:listening:extended-only', '1');
  const { view } = await boot(EC_NAV, WITH_TOC, '/', kv);
  await waitFor(() => expect(view.getByLabelText('Open navigation menu')).toBeTruthy());
  await waitFor(async () => {
    await fireEventAsync.press(view.getByLabelText('Open navigation menu'));
    expect(view.getByTestId('navigator-menu')).toBeTruthy();
  });
  await waitFor(() => expect(view.getByTestId('navigator-switch-extended').props.on).toBe(true));
  expect(view.getByTestId('navigator-switch-summaries').props.on).toBe(false);
  expect(view.getByTestId('navigator-tag-canon-book-19')).toBeTruthy();
  await view.unmountAsync();
});

test('before /toc answers (404, as production today) the EC app keeps the old menu', async () => {
  const { view, calls } = await boot(EC_NAV, EC_ANSWERS);
  await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/v1/content/toc'))).toBe(true));
  await fireEventAsync.press(view.getByLabelText('Open navigation menu'));
  expect(await view.findByTestId('native-navigation-menu')).toBeTruthy();
  expect(view.queryByTestId('navigator-menu')).toBeNull();
  await view.unmountAsync();
});

test('a vertical without the block renders the old menu even when /toc answers (rows unchanged)', async () => {
  const { view, calls } = await boot(EC_OLD, WITH_TOC);
  await fireEventAsync.press(view.getByLabelText('Open navigation menu'));
  const menu = await view.findByTestId('native-navigation-menu');
  expect(view.queryByTestId('navigator-menu')).toBeNull();
  await fireEventAsync.press(within(menu).getByTestId('native-navigation-tab-catalogue'));
  await within(menu).findByTestId('native-navigation-work-bk_genesis');
  const rows = within(menu).getAllByTestId(/^native-navigation-(work|group)-/).map((row) => row.props.testID);
  expect(rows).toMatchSnapshot();
  expect(within(menu).getByText('Listening preferences')).toBeTruthy();
  // No block: the tree is never asked for.
  expect(calls.some((c) => c.url.endsWith('/api/v1/content/toc'))).toBe(false);
  await view.unmountAsync();
});

test('Aquinas: Part → treatise → question (loaded on demand) → article opens the article as the unit', async () => {
  const dir = '../../../../apps/cte/verticals/aquinas';
  const config = parseVerticalConfig({ ...require(`${dir}/vertical.json`), theme: require(`${dir}/theme.json`) });
  const { AQ_ANSWERS } = require('./helpers');
  const { view, history, calls } = await boot(config, {
    ...AQ_ANSWERS,
    '/api/v1/content/toc': require('./fixtures/aq-toc.json'),
    '/api/v1/content/toc?node=I.2': require('./fixtures/aq-toc-node-I.2.json'),
  });
  await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/v1/content/toc'))).toBe(true));
  await fireEventAsync.press(view.getAllByLabelText('Open navigation menu')[0]);
  const menu = await view.findByTestId('navigator-menu');
  expect(within(menu).queryByTestId('navigator-switches')).toBeNull();
  expect(within(menu).getByTestId('navigator-title').props.children).toBe('The Summa');
  await fireEventAsync.press(within(menu).getByTestId('navigator-row-I'));
  await fireEventAsync.press(within(menu).getByTestId('navigator-row-I.t2'));
  await fireEventAsync.press(within(menu).getByTestId('navigator-row-I.2'));
  await fireEventAsync.press(await within(menu).findByTestId('navigator-row-I.2.3'));
  await waitFor(() => expect(history.current()).toBe('/read/bk_summa-theologiae/ed_summa-theologiae-1920?unit=I.2.3'));
  expect(calls.some((c) => c.url.endsWith('/api/v1/content/toc?node=I.2'))).toBe(true);
  await view.unmountAsync();
});
