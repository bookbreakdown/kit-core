/**
 * Continuous Bible navigation, Chunk 9b: coming back finds you where you were (both native apps). The shell keeps the
 * route (with the reader's place) in the device store and puts it back at launch unless a deep link opens the app; the
 * player is rebuilt from its "now playing" record through the content client, paused at the saved time.
 */
import { act, renderAsync, waitFor } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { AppState, Pressable, ScrollView, Text, View } from 'react-native';
import { parseNowPlaying } from '@libraryofages/player';
import { parseVerticalConfig, type VerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { isDeepLink, nowPlayingStorageKey, parseSavedRoute, routeStorageKey, shellPlaylistRestore } from '../placeRestore';
import { createContentClient } from '../content';
import { AQ_ANSWERS, EC_ANSWERS, FakeEngine, FakeHost, fixtureFetch, fixtureRequest, hostApi, memoryKv } from './helpers';

void [Pressable, ScrollView, Text, View];

const vertical = (key: 'ethiopiancanon' | 'aquinas') => parseVerticalConfig({
  ...require(`../../../../apps/cte/verticals/${key}/vertical.json`),
  theme: require(`../../../../apps/cte/verticals/${key}/theme.json`),
});
const EC = vertical('ethiopiancanon');
const AQ = vertical('aquinas');
const PLAIN_EC = parseVerticalConfig(require('./fixtures/ec.vertical.json')); // no native consumer block: behaves as before
const ROUTE_KEY = routeStorageKey('ethiopiancanon');
const NOW_KEY = nowPlayingStorageKey('ethiopiancanon');
const READ = '/read/bk_genesis/ed_v1-brenton?at=2%3A4';
let seq = 0;

let appStateHandlers: Array<(s: string) => void> = [];
beforeEach(() => {
  hostApi.onMessage = null; hostApi.sent = []; hostApi.html = '';
  appStateHandlers = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => {
    appStateHandlers.push(h);
    return { remove: () => { appStateHandlers = appStateHandlers.filter((x) => x !== h); } };
  }) as never);
});
afterEach(() => { jest.restoreAllMocks(); });

async function boot(config: VerticalConfig, opts: {
  kv?: ReturnType<typeof memoryKv>; entry?: string; launchUrl?: string | null; answers?: Record<string, unknown>; platform?: ShellHost['platform'];
} = {}) {
  const kv = opts.kv ?? memoryKv();
  const history = memoryHistory(opts.entry ?? '/');
  const engine = new FakeEngine();
  const host: ShellHost = {
    platform: opts.platform ?? 'android', appVersion: '0.1.0', kv,
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    history, engineFactory: () => engine, hostComponent: FakeHost, fetch: fixtureFetch(opts.answers ?? EC_ANSWERS),
    launchUrl: async () => opts.launchUrl ?? null,
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `place-test-${++seq}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  return { view, history, kv, engine };
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const saved = (kv: ReturnType<typeof memoryKv>, key = ROUTE_KEY) => (kv.map.get(key) ? JSON.parse(kv.map.get(key)!).path : null);

test('the route (with the reader place) is saved on every route change and when the app goes to the background', async () => {
  const { history, kv, view } = await boot(EC);
  await settle();
  expect(saved(kv)).toBe('/');
  act(() => { history.push('/library?q=Genesis'); });
  await settle();
  expect(saved(kv)).toBe('/library?q=Genesis');
  act(() => { history.push(READ); });
  await settle();
  expect(saved(kv)).toBe(READ);
  // Backgrounding writes it again (whatever wrote last), and sign-in tokens are never written.
  kv.map.delete(ROUTE_KEY);
  act(() => { appStateHandlers.forEach((h) => h('background')); });
  await settle();
  expect(saved(kv)).toBe(READ);
  act(() => { history.push('/auth/magic-link/abcdefgh12345678'); });
  await settle();
  expect(saved(kv)).toBe(READ);
  await view.unmountAsync();
});

test('at launch the saved screen and verse come back (over Home, so Back goes Home)', async () => {
  const kv = memoryKv();
  kv.map.set(ROUTE_KEY, JSON.stringify({ v: 1, path: READ, savedAt: 1 }));
  const { view, history } = await boot(EC, { kv });
  await waitFor(() => expect(view.getByTestId('shell-screen-reader')).toBeTruthy());
  expect(history.stack()).toEqual(['/', READ]);
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  act(() => { hostApi.onMessage!({ type: 'ready' } as never); });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  act(() => { hostApi.onMessage!({ type: 'page', page: 0, count: 8, offsetPct: 0, anchor: '1' }); });
  // The reader goes to the saved verse.
  await waitFor(() => expect(JSON.stringify(hostApi.sent) + hostApi.html).toMatch(/data-anchor=\\?"2:4\\?"/));
  act(() => { history.back(); });
  await waitFor(() => expect(view.getByTestId('native-home')).toBeTruthy());
  await view.unmountAsync();
});

test('Aquinas: a saved Summa article reopens', async () => {
  const kv = memoryKv();
  const path = '/read-document/devotional/advent-11';
  kv.map.set(routeStorageKey('aquinas'), JSON.stringify({ v: 1, path }));
  const { history, view } = await boot(AQ, { kv, answers: AQ_ANSWERS });
  await waitFor(() => expect(history.current()).toBe(path));
  await view.unmountAsync();
});

test('a deep link at launch wins over the saved screen', async () => {
  const kv = memoryKv();
  kv.map.set(ROUTE_KEY, JSON.stringify({ v: 1, path: READ }));
  // The host's Linking pushes the link onto the history (as apps/cte does), and reports it as the launch URL.
  const { history, view } = await boot(EC, { kv, launchUrl: 'cte-ethiopiancanon://library?q=Enoch' });
  act(() => { history.push('/library?q=Enoch'); });
  await settle(); await settle();
  expect(history.current()).toBe('/library?q=Enoch');
  expect(history.stack()).not.toContain(READ);
  expect(saved(kv)).toBe('/library?q=Enoch');
  await view.unmountAsync();
});

test('a deep link reported before the link reaches the history still wins (no restore underneath it)', async () => {
  const kv = memoryKv();
  kv.map.set(ROUTE_KEY, JSON.stringify({ v: 1, path: READ }));
  const { history, view } = await boot(EC, { kv, launchUrl: 'cte-ethiopiancanon://courses' });
  await settle(); await settle();
  expect(history.stack()).toEqual(['/']);
  await view.unmountAsync();
});

test('a history that starts on a link (entry path) is never replaced by the saved screen', async () => {
  const kv = memoryKv();
  kv.map.set(ROUTE_KEY, JSON.stringify({ v: 1, path: READ }));
  const { history, view } = await boot(EC, { kv, entry: '/courses' });
  await settle(); await settle();
  expect(history.stack()).toEqual(['/courses']);
  await view.unmountAsync();
});

test('the media notification\'s tap is not a deep link: the saved screen comes back', async () => {
  expect(isDeepLink('trackplayer://notification.click', EC.shell.tabs)).toBe(false);
  expect(isDeepLink('cte-ethiopiancanon://read/bk_genesis/ed_v1-brenton', EC.shell.tabs)).toBe(true);
  expect(isDeepLink(null, EC.shell.tabs)).toBe(false);
  const kv = memoryKv();
  kv.map.set(ROUTE_KEY, JSON.stringify({ v: 1, path: READ }));
  const { history, view } = await boot(EC, { kv, launchUrl: 'trackplayer://notification.click' });
  await waitFor(() => expect(history.current()).toBe(READ));
  await view.unmountAsync();
});

test.each([
  ['a path that no longer parses', JSON.stringify({ v: 1, path: '/nowhere/at/all' })],
  ['corrupt JSON', '{"v":1,"pa'],
  ['a sign-in token route', JSON.stringify({ v: 1, path: '/auth/magic-link/abcdefgh12345678' })],
])('a bad saved route (%s) is discarded: Home, never a dead screen', async (_label, raw) => {
  const kv = memoryKv();
  kv.map.set(ROUTE_KEY, raw);
  const { view, history } = await boot(EC, { kv });
  await waitFor(() => expect(view.getByTestId('native-home')).toBeTruthy());
  await settle();
  expect(history.stack()).toEqual(['/']);
  expect(saved(kv)).toBe('/'); // the bad record is gone; Home is what is saved now
  expect(parseSavedRoute(raw, EC.shell.tabs)).toBeNull();
  await view.unmountAsync();
});

test('a build without the native consumer block (and the web) neither saves nor restores the route', async () => {
  const kv = memoryKv();
  kv.map.set(ROUTE_KEY, JSON.stringify({ v: 1, path: READ }));
  const plain = await boot(PLAIN_EC, { kv });
  await settle(); await settle();
  expect(plain.history.stack()).toEqual(['/']);
  act(() => { plain.history.push('/library'); });
  await settle();
  expect(saved(kv)).toBe(READ); // untouched
  await plain.view.unmountAsync();
});

test('the player comes back at launch from its record, paused at the saved time, through the content client', async () => {
  const kv = memoryKv();
  kv.map.set(NOW_KEY, JSON.stringify({
    v: 1, playlistRef: { kind: 'edition', workId: 'bk_genesis', editionId: 'ed_v1-brenton' }, playlistId: 'ed_v1-brenton', title: 'Genesis',
    trackIndex: 1, positionSeconds: 61.5, rate: 1, playing: true, savedAt: 1,
  }));
  const { view, engine } = await boot(EC, { kv });
  await waitFor(() => expect(view.getByTestId('mini-player')).toBeTruthy());
  expect(engine.loads).toEqual([{ ids: expect.any(Array), index: 1, position: 61.5 }]);
  expect(engine.st.playing).toBe(false);
  await view.unmountAsync();
});

test('a now-playing record whose recording cannot be fetched is discarded at launch (no empty player)', async () => {
  const kv = memoryKv();
  kv.map.set(NOW_KEY, JSON.stringify({
    v: 1, playlistRef: { kind: 'edition', workId: 'bk_exodus', editionId: 'ed_v1-brenton' }, playlistId: 'ed_exodus', title: 'Exodus',
    trackIndex: 0, positionSeconds: 10, rate: 1, playing: false, savedAt: 1,
  }));
  const { view, engine } = await boot(EC, { kv });
  await waitFor(() => expect(kv.map.has(NOW_KEY)).toBe(false));
  expect(view.queryByTestId('mini-player')).toBeNull();
  expect(engine.loads).toEqual([]);
  await view.unmountAsync();
});

test('every recording the content client answers carries its way back (Playlist.ref), which the record keeps', async () => {
  const content = createContentClient(fixtureRequest(EC_ANSWERS));
  const answer = await content.audio('bk_genesis', 'ed_v1-brenton');
  expect(answer.playlist.ref).toEqual({ kind: 'edition', workId: 'bk_genesis', editionId: 'ed_v1-brenton' });
  const restore = shellPlaylistRestore({ content: () => content, rememberOffers: () => {}, ready: async () => {} });
  const again = await restore({ v: 1, playlistRef: { ...answer.playlist.ref!, nodeId: 'bk_genesis#2' }, playlistId: answer.playlist.id, title: 'Genesis', trackIndex: 1, positionSeconds: 5, rate: 1, playing: false, savedAt: 1 });
  expect(again?.tracks).toHaveLength(2);
  expect(again?.ref).toEqual({ kind: 'edition', workId: 'bk_genesis', editionId: 'ed_v1-brenton', nodeId: 'bk_genesis#2' });
  const docs = createContentClient(fixtureRequest({ '/api/v1/content/documents/lesson/foundation-1/audio': { playlist: { id: 'lesson:foundation-1', title: 'Lesson 1', tracks: [] } } }));
  expect((await docs.audioRef('lesson', 'foundation-1')).playlist.ref).toEqual({ kind: 'document', docKind: 'lesson', id: 'foundation-1' });
  // Unknown refs and empty recordings are not restorable.
  expect(await restore({ v: 1, playlistRef: { kind: 'tree' }, playlistId: 'x', title: '', trackIndex: 0, positionSeconds: 0, rate: 1, playing: false, savedAt: 1 })).toBeNull();
  expect(await restore({ v: 1, playlistRef: null, playlistId: 'x', title: '', trackIndex: 0, positionSeconds: 0, rate: 1, playing: false, savedAt: 1 })).toBeNull();
});
