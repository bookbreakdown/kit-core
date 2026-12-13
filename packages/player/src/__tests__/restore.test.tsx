/**
 * Continuous Bible navigation, Chunk 9b: the player comes back after the app is backgrounded or its process is killed.
 * The "now playing" record, the rebuild at launch (paused, at the saved time), re-attaching to a running audio service,
 * the engine kept across sign-in / progress-sync changes, and a failed engine setup that is retried instead of cached.
 */
import { useEffect } from 'react';
import { AppState, Text } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { ListeningPosition, Playlist, ProgressStore, Track } from '@libraryofages/kit-core';
import { Emitter, type AttachedSession, type AudioEngine, type EngineEventName, type EngineEvents, type EngineState } from '../engine/AudioEngine';
import { PlayerProvider, usePlayer } from '../PlayerProvider';
import { MiniPlayer } from '../ui/MiniPlayer';
import { FullPlayerSheet } from '../ui/FullPlayerSheet';
import { AUDIO_START_ERROR, forceEngineSetupFailures, kvNowPlayingStore, parseNowPlaying, type NowPlayingRecord } from '../nowPlaying';
import type { PlayerContextValue } from '../types';

class FakeEngine implements AudioEngine {
  tracks: Track[] = [];
  st: EngineState = { index: 0, positionSeconds: 0, durationSeconds: 100, playing: false, rate: 1 };
  loads: Array<{ index: number; position: number }> = [];
  plays = 0;
  setups = 0;
  destroyed = 0;
  session: AttachedSession | null = null;
  readonly em = new Emitter();
  async setup() { this.setups += 1; }
  async load(tracks: Track[], index: number, position: number) { this.tracks = tracks; this.loads.push({ index, position }); this.st = { ...this.st, index, positionSeconds: position, durationSeconds: tracks[index]?.durationSeconds ?? 100 }; this.em.emit('trackChanged', { index, automatic: false }); this.emit(); }
  async play() { this.plays += 1; this.st.playing = true; this.emit(); }
  async pause() { this.st.playing = false; this.emit(); }
  async seekTo(s: number) { this.st.positionSeconds = s; this.emit(); }
  async skipTo(i: number, p = 0) { this.st.index = i; this.st.positionSeconds = p; this.em.emit('trackChanged', { index: i, automatic: false }); this.emit(); }
  async setRate(r: number) { this.st.rate = r; this.emit(); }
  async setVolume() {}
  setAutoAdvance() {}
  state() { return { ...this.st }; }
  on<E extends EngineEventName>(e: E, h: (p: EngineEvents[E]) => void) { return this.em.on(e, h); }
  destroy() { this.destroyed += 1; this.em.clear(); }
  emit() { this.em.emit('progress', this.state()); }
}
/** An engine whose service outlives the JavaScript app (Android): `attach` reads back what it holds. */
class ServiceEngine extends FakeEngine {
  async attach() { await this.setup(); if (this.session) { this.tracks = this.session.tracks; this.st = { ...this.session }; } return this.session; }
}

const memoryStore = (): ProgressStore & { data: Map<string, ListeningPosition> } => {
  const data = new Map<string, ListeningPosition>();
  return { data, load: async (id) => data.get(id) ?? null, save: async (id, p) => { data.set(id, p); } };
};
const memoryKv = () => {
  const map = new Map<string, string>();
  return { map, get: async (k: string) => map.get(k) ?? null, set: async (k: string, v: string) => { map.set(k, v); }, del: async (k: string) => { map.delete(k); } };
};
const KEY = 'ethiopiancanon:player:now-playing';
const theme = { name: 't', colors: { background: 'paper', text: 'ink', muted: 'ash', accent: 'ember', surface: 'card', border: 'line' }, fonts: { serif: 'serif', sans: 'sans' } };
const track = (id: string, i: number, extra: Partial<Track> = {}): Track => ({ id, index: i, title: `Genesis ${i + 1}`, source: { kind: 'url', url: `cdn://${id}.mp3` }, durationSeconds: 300, backMatter: false, ...extra });
const genesis: Playlist = {
  id: 'bk_genesis:ed_v1-brenton', title: 'Genesis', finishTrackIndex: null,
  tracks: Array.from({ length: 8 }, (_, i) => track(`gen-${i + 1}`, i)),
  ref: { kind: 'edition', workId: 'bk_genesis', editionId: 'ed_v1-brenton' },
};
const record = (extra: Partial<NowPlayingRecord> = {}): NowPlayingRecord => ({
  v: 1, playlistRef: genesis.ref!, playlistId: genesis.id, title: 'Genesis', trackIndex: 5, positionSeconds: 123.4, rate: 1.25, playing: true, savedAt: 1, ...extra,
});

let api: PlayerContextValue | null = null;
function Grab() { const p = usePlayer(); useEffect(() => { api = p; }); return <Text testID="pos">{`${p.index}:${p.positionSeconds}:${p.playing}`}</Text>; }
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const flush = async () => { for (let i = 0; i < 4; i += 1) await settle(); };

function mount(engine: FakeEngine, props: Partial<React.ComponentProps<typeof PlayerProvider>> = {}) {
  const engineFactory = jest.fn(() => engine);
  const store = props.progressStore ?? memoryStore();
  const view = render(
    <PlayerProvider theme={theme} progressStore={store} engineFactory={engineFactory} {...props}>
      <Grab />
      <MiniPlayer theme={theme} />
      <FullPlayerSheet theme={theme} />
    </PlayerProvider>,
  );
  return { view, engineFactory, store };
}

let appStateHandlers: Array<(s: string) => void> = [];
beforeEach(() => {
  api = null;
  appStateHandlers = [];
  forceEngineSetupFailures(0);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => {
    appStateHandlers.push(h);
    return { remove: () => { appStateHandlers = appStateHandlers.filter((x) => x !== h); } };
  }) as never);
});
afterEach(() => { jest.restoreAllMocks(); });

test('the now-playing record is saved while playing (every few seconds) and when the app goes to the background', async () => {
  jest.useFakeTimers();
  try {
    const kv = memoryKv();
    const engine = new FakeEngine();
    mount(engine, { nowPlayingStore: kvNowPlayingStore(kv, KEY), saveIntervalMs: 5000 });
    await act(async () => { await api!.load(genesis, { trackIndex: 5, positionSeconds: 0 }); });
    act(() => { api!.play(); });
    await act(async () => { engine.st.positionSeconds = 42; engine.emit(); });
    kv.map.delete(KEY);
    await act(async () => { jest.advanceTimersByTime(5000); });
    const saved = parseNowPlaying(kv.map.get(KEY));
    expect(saved).toMatchObject({ playlistId: genesis.id, playlistRef: genesis.ref, title: 'Genesis', trackIndex: 5, positionSeconds: 42, playing: true });
    // Backgrounding writes it at once, with the latest time.
    await act(async () => { engine.st.positionSeconds = 61; engine.emit(); });
    kv.map.delete(KEY);
    act(() => { appStateHandlers.forEach((h) => h('background')); });
    expect(parseNowPlaying(kv.map.get(KEY))).toMatchObject({ trackIndex: 5, positionSeconds: 61 });
  } finally {
    jest.useRealTimers();
  }
});

test('at launch the player is rebuilt from the record, paused at the saved time (within 5 s), and plays from there', async () => {
  const kv = memoryKv();
  kv.map.set(KEY, JSON.stringify(record()));
  const engine = new FakeEngine();
  const restore = jest.fn(async () => genesis);
  const { view } = mount(engine, { nowPlayingStore: kvNowPlayingStore(kv, KEY), restore });
  await waitFor(() => expect(view.getByTestId('mini-player')).toBeTruthy());
  expect(restore).toHaveBeenCalledWith(expect.objectContaining({ playlistRef: genesis.ref, trackIndex: 5 }));
  expect(engine.loads).toEqual([{ index: 5, position: 123.4 }]);
  expect(Math.abs(api!.positionSeconds - 123.4)).toBeLessThanOrEqual(5);
  expect(api!.rate).toBe(1.25);
  // Never playing by itself.
  expect(engine.plays).toBe(0);
  expect(api!.playing).toBe(false);
  expect(view.getByTestId('mini-title').props.children).toBe('Genesis 6');
  fireEvent.press(view.getByTestId('mini-toggle'));
  await settle();
  expect(engine.plays).toBe(1);
  expect(engine.st).toMatchObject({ index: 5, positionSeconds: 123.4, playing: true });
});

test.each([
  ['corrupt JSON', '{"v":1,"playlistId":', jest.fn(async () => genesis)],
  ['a partial record (no playlist id)', JSON.stringify({ v: 1, trackIndex: 2, positionSeconds: 10 }), jest.fn(async () => genesis)],
  ['a playlist the host can no longer fetch', JSON.stringify(record()), jest.fn(async () => null)],
  ['a fetch that fails', JSON.stringify(record()), jest.fn(async () => { throw new Error('offline'); })],
  ['a track that is gone', JSON.stringify(record({ trackIndex: 40 })), jest.fn(async () => genesis)],
  ['a track now locked', JSON.stringify(record()), jest.fn(async () => ({ ...genesis, tracks: genesis.tracks.map((t) => ({ ...t, access: { state: 'locked' as const, offerKey: 'ec-audio' } })) }))],
])('%s is discarded at launch: no empty player, and Listen still builds the player', async (_label, raw, restore) => {
  const kv = memoryKv();
  kv.map.set(KEY, raw);
  const engine = new FakeEngine();
  const onOfferRequired = jest.fn();
  const { view } = mount(engine, { nowPlayingStore: kvNowPlayingStore(kv, KEY), restore, onOfferRequired });
  await flush();
  expect(kv.map.has(KEY)).toBe(false);
  expect(view.queryByTestId('mini-player')).toBeNull();
  expect(engine.loads).toEqual([]);
  expect(onOfferRequired).not.toHaveBeenCalled(); // never an offer popping up at launch
  // Listen (a host load) still works.
  await act(async () => { await api!.load(genesis, { trackIndex: 0, positionSeconds: 0 }); });
  act(() => { api!.play(); });
  await settle();
  expect(view.getByTestId('mini-player')).toBeTruthy();
  expect(engine.st.playing).toBe(true);
});

test('a Listen tapped while the launch restore is still fetching wins over the restore', async () => {
  const kv = memoryKv();
  kv.map.set(KEY, JSON.stringify(record()));
  const engine = new FakeEngine();
  let release: (p: Playlist) => void = () => {};
  const restore = jest.fn(() => new Promise<Playlist>((r) => { release = r; }));
  mount(engine, { nowPlayingStore: kvNowPlayingStore(kv, KEY), restore });
  await settle();
  const other: Playlist = { id: 'bk_exodus:ed_v1-brenton', title: 'Exodus', tracks: [track('ex-1', 0)], finishTrackIndex: null };
  await act(async () => { await api!.load(other, { trackIndex: 0, positionSeconds: 0 }); });
  await act(async () => { release(genesis); });
  await flush();
  expect(api!.playlist?.id).toBe('bk_exodus:ed_v1-brenton');
  expect(engine.loads).toEqual([{ index: 0, position: 0 }]);
});

test('closing the player clears the record (nothing to rebuild)', async () => {
  const kv = memoryKv();
  const engine = new FakeEngine();
  mount(engine, { nowPlayingStore: kvNowPlayingStore(kv, KEY) });
  await act(async () => { await api!.load(genesis, { trackIndex: 1, positionSeconds: 3 }); });
  act(() => { api!.pause(); });
  await settle();
  expect(kv.map.has(KEY)).toBe(true);
  await act(async () => { await api!.close(); });
  await settle();
  expect(kv.map.has(KEY)).toBe(false);
});

test('re-attach: a running audio service keeps playing and the provider reads back its queue and place (no second player)', async () => {
  const kv = memoryKv();
  kv.map.set(KEY, JSON.stringify(record({ trackIndex: 2, positionSeconds: 50 })));
  const engine = new ServiceEngine();
  // The service still holds Genesis, now on chapter 4 at 77 s, playing (the notification kept it going).
  engine.session = { tracks: genesis.tracks.map((t) => ({ ...t, title: t.title })), index: 3, positionSeconds: 77, durationSeconds: 300, playing: true, rate: 1 };
  const restore = jest.fn(async () => genesis);
  const { view } = mount(engine, { nowPlayingStore: kvNowPlayingStore(kv, KEY), restore });
  await waitFor(() => expect(view.getByTestId('mini-player')).toBeTruthy());
  expect(engine.loads).toEqual([]); // nothing reloaded: the queue is the service's
  expect(api!.playlist?.id).toBe(genesis.id);
  expect(api!).toMatchObject({ index: 3, positionSeconds: 77, playing: true });
  // Events from the service reach the provider.
  await act(async () => { engine.st.positionSeconds = 80; engine.emit(); });
  expect(api!.positionSeconds).toBe(80);
  // Pause from the app reaches the service.
  fireEvent.press(view.getByTestId('mini-toggle'));
  await settle();
  expect(engine.st.playing).toBe(false);
});

test('re-attach without a host restore still shows the service queue (titles from the service), never an empty player', async () => {
  const engine = new ServiceEngine();
  engine.session = { tracks: [track('native-0', 0, { title: 'Genesis 6' })], index: 0, positionSeconds: 12, durationSeconds: 300, playing: false, rate: 1 };
  const { view } = mount(engine);
  await waitFor(() => expect(view.getByTestId('mini-player')).toBeTruthy());
  expect(view.getByTestId('mini-title').props.children).toBe('Genesis 6');
});

test('a sign-in or a progress-sync change keeps the same engine and its listeners (the player stays attached)', async () => {
  const engine = new FakeEngine();
  const engineFactory = jest.fn(() => engine);
  const first = memoryStore();
  const tree = (store: ProgressStore) => (
    <PlayerProvider theme={theme} progressStore={store} engineFactory={engineFactory}>
      <Grab /><MiniPlayer theme={theme} />
    </PlayerProvider>
  );
  const view = render(tree(first));
  await act(async () => { await api!.load(genesis, { trackIndex: 2, positionSeconds: 10 }); });
  act(() => { api!.play(); });
  await settle();
  // Progress sync turns on after sign-in: the provider gets a new store (and with it a new save callback).
  const second = memoryStore();
  view.rerender(tree(second));
  await settle();
  expect(engine.destroyed).toBe(0);
  expect(engineFactory).toHaveBeenCalledTimes(1);
  // Still attached: engine events move the player, and the same recording shows in the mini player.
  await act(async () => { engine.st.positionSeconds = 33; engine.emit(); });
  expect(api!).toMatchObject({ index: 2, positionSeconds: 33, playing: true });
  expect(view.getByTestId('mini-title').props.children).toBe('Genesis 3');
  // Saves now go to the new store.
  act(() => { api!.pause(); });
  expect(second.data.get(genesis.id)).toMatchObject({ trackIndex: 2, positionSeconds: 33 });
  // A real unmount detaches (the service, where there is one, keeps running).
  view.unmount();
  expect(engine.destroyed).toBe(1);
});

test('engine setup failure: Listen shows a readable error; tapping it retries the setup and plays (check 30)', async () => {
  const engine = new FakeEngine();
  const { view } = mount(engine);
  forceEngineSetupFailures(1);
  // The host's Listen: load, then play() at once (as ReaderScreen and canon playback do).
  await act(async () => { await api!.load(genesis, { trackIndex: 0, positionSeconds: 0 }); api!.play(); });
  await settle();
  expect(view.getByTestId('mini-error')).toBeTruthy();
  expect(view.getByText(AUDIO_START_ERROR)).toBeTruthy();
  expect(engine.plays).toBe(0);
  expect(engine.loads).toEqual([]);
  fireEvent.press(view.getByTestId('mini-error'));
  await flush();
  expect(view.queryByTestId('mini-error')).toBeNull();
  expect(engine.loads).toEqual([{ index: 0, position: 0 }]);
  expect(engine.plays).toBe(1);
});

test('engine setup failure twice: the error stays; a later Listen (a new host load) retries and plays', async () => {
  const engine = new FakeEngine();
  const { view } = mount(engine);
  forceEngineSetupFailures(2);
  await act(async () => { await api!.load(genesis); api!.play(); });
  fireEvent.press(view.getByTestId('mini-error'));
  await flush();
  expect(view.getByTestId('mini-error')).toBeTruthy(); // the second setup failed too: still readable, still tappable
  await act(async () => { await api!.load(genesis); api!.play(); });
  await settle();
  expect(view.queryByTestId('mini-error')).toBeNull();
  expect(engine.plays).toBe(1);
});

test('a restore whose engine setup fails keeps the recording; Play retries the setup then plays', async () => {
  const kv = memoryKv();
  kv.map.set(KEY, JSON.stringify(record()));
  const engine = new FakeEngine();
  forceEngineSetupFailures(1);
  const { view } = mount(engine, { nowPlayingStore: kvNowPlayingStore(kv, KEY), restore: async () => genesis });
  await waitFor(() => expect(view.getByTestId('mini-player')).toBeTruthy());
  expect(view.queryByTestId('mini-error')).toBeNull(); // nothing asked to play yet
  expect(kv.map.has(KEY)).toBe(true);
  fireEvent.press(view.getByTestId('mini-toggle'));
  await flush();
  expect(engine.loads).toEqual([{ index: 5, position: 123.4 }]);
  expect(engine.plays).toBe(1);
});

test('the test hook is inert outside development and tests', () => {
  const g = globalThis as { __DEV__?: boolean; process?: { env: Record<string, string | undefined> } };
  const dev = g.__DEV__;
  const worker = g.process!.env.JEST_WORKER_ID;
  try {
    g.__DEV__ = false;
    delete g.process!.env.JEST_WORKER_ID;
    forceEngineSetupFailures(3);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { consumeForcedSetupFailure } = require('../nowPlaying');
    expect(consumeForcedSetupFailure()).toBe(false);
  } finally {
    g.__DEV__ = dev;
    g.process!.env.JEST_WORKER_ID = worker;
  }
});
