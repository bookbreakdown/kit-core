import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { ProgressSync, type ListeningPosition, type Playlist, type ProgressStore, type ProgressSyncTransport, type SyncRecord, type Track, type TrackSource } from '@libraryofages/kit-core';
import { Emitter, type AudioEngine, type EngineEventName, type EngineEvents, type EngineState } from '../engine/AudioEngine';
import { PlayerProvider, usePlayer } from '../PlayerProvider';
import { FullPlayerSheet } from '../ui/FullPlayerSheet';
import { MiniPlayer } from '../ui/MiniPlayer';
import type { PlayerContextValue } from '../types';

/** A scriptable engine: tests drive time and endings by hand. */
class FakeEngine implements AudioEngine {
  tracks: Track[] = [];
  st: EngineState = { index: 0, positionSeconds: 0, durationSeconds: 10, playing: false, rate: 1 };
  volume = 1;
  autoAdvance = true;
  loads: Array<{ tracks: Track[]; index: number; position: number }> = [];
  readonly em = new Emitter();
  async setup() {}
  async load(tracks: Track[], index: number, position: number) { this.tracks = tracks; this.loads.push({ tracks, index, position }); this.st = { ...this.st, index, positionSeconds: position, durationSeconds: tracks[index]?.durationSeconds ?? 10 }; this.em.emit('trackChanged', { index, automatic: false }); this.emit(); }
  async play() { this.st.playing = true; this.emit(); }
  async pause() { this.st.playing = false; this.emit(); }
  async seekTo(s: number) { this.st.positionSeconds = Math.min(s, this.st.durationSeconds); this.emit(); }
  async skipTo(i: number, p = 0) { this.st.index = i; this.st.positionSeconds = p; this.st.durationSeconds = this.tracks[i]?.durationSeconds ?? 10; this.em.emit('trackChanged', { index: i, automatic: false }); this.emit(); }
  async setRate(r: number) { this.st.rate = r; this.emit(); }
  async setVolume(v: number) { this.volume = v; }
  setAutoAdvance(e: boolean) { this.autoAdvance = e; }
  state() { return { ...this.st }; }
  on<E extends EngineEventName>(e: E, h: (p: EngineEvents[E]) => void) { return this.em.on(e, h); }
  destroy() {}
  emit() { this.em.emit('progress', this.state()); }
  tick(seconds: number) { this.st.positionSeconds += seconds; this.emit(); }
  endTrack() {
    const i = this.st.index;
    this.em.emit('trackEnded', { index: i });
    if (i + 1 < this.tracks.length && this.autoAdvance) { this.st.index = i + 1; this.st.positionSeconds = 0; this.em.emit('trackChanged', { index: i + 1, automatic: true }); this.emit(); }
    else if (i + 1 >= this.tracks.length) { this.st.playing = false; this.em.emit('ended', { index: i }); this.emit(); }
  }
}

function memoryStore(initial: Record<string, ListeningPosition> = {}): ProgressStore & { saves: Array<[string, ListeningPosition]> } {
  const data = new Map(Object.entries(initial));
  const saves: Array<[string, ListeningPosition]> = [];
  return { saves, load: async (id) => data.get(id) ?? null, save: async (id, p) => { data.set(id, p); saves.push([id, p]); } };
}

const theme = { name: 't', colors: { background: 'paper', text: 'ink', muted: 'ash', accent: 'ember', surface: 'card', border: 'line' }, fonts: { serif: 'serif', sans: 'sans' } };
const track = (id: string, i: number, extra: Partial<Track> = {}): Track => ({ id, index: i, title: `Track ${id}`, source: { kind: 'url', url: `cdn://${id}.mp3` }, durationSeconds: 10, backMatter: false, ...extra });
const playlist: Playlist = { id: 'book', title: 'Book', tracks: [track('a', 0), track('b', 1), track('c', 2)], finishTrackIndex: 2 };

let api: PlayerContextValue | null = null;
function Grab() { const p = usePlayer(); useEffect(() => { api = p; }); return <Text testID="pos">{`${p.index}:${p.positionSeconds}:${p.playing ? 'playing' : 'paused'}:${p.rate}`}</Text>; }

function mount(engine: FakeEngine, extra: Partial<React.ComponentProps<typeof PlayerProvider>> = {}, store = memoryStore()) {
  const utils = render(
    <PlayerProvider theme={theme} progressStore={store} engineFactory={() => engine} {...extra}>
      <Grab />
      <MiniPlayer theme={theme} />
      <FullPlayerSheet theme={theme} />
    </PlayerProvider>,
  );
  return { ...utils, store };
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => { api = null; jest.useRealTimers(); });

function accountServer() {
  const rows = new Map<string, SyncRecord & { seq: number }>(); let seq = 0;
  const t: ProgressSyncTransport = {
    account: () => '42',
    push: async (records) => ({ rejected: [], records: records.map((r) => {
      const id = `${r.kind}|${r.key}`; const cur = rows.get(id);
      if (!cur || r.updatedAt > cur.updatedAt) rows.set(id, { ...r, seq: ++seq });
      const { seq: _s, ...w } = rows.get(id)!; return w;
    }) }),
    pull: async (c) => ({ records: [...rows.values()].filter((r) => r.seq > Number(c ?? 0)).map(({ seq: _s, ...r }) => r), cursor: String(seq) }),
  };
  return { t, rows };
}
const kv = () => { const m = new Map<string, string>(); return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); } }; };

test('progress sync on (OA-SYNC): a listening place saved on device A is where device B starts', async () => {
  const server = accountServer();
  const a = new ProgressSync({ kv: kv(), transport: server.t, pushDelayMs: 0 });
  const b = new ProgressSync({ kv: kv(), transport: server.t, pushDelayMs: 0 });
  const engineA = new FakeEngine();
  const viewA = render(<PlayerProvider theme={theme} progressSync={a} engineFactory={() => engineA}><Grab /></PlayerProvider>);
  await settle();
  await act(async () => { await api!.load(playlist); });
  await act(async () => { api!.goTo(1); });
  await act(async () => { engineA.tick(7); });
  await act(async () => { api!.pause(); });
  viewA.unmount();
  await act(async () => { await a.sync(); });
  expect(server.rows.get('listening|book')?.value).toEqual({ trackIndex: 1, positionSeconds: 7, rate: 1 });

  api = null;
  const engineB = new FakeEngine();
  render(<PlayerProvider theme={theme} progressSync={b} engineFactory={() => engineB}><Grab /></PlayerProvider>);
  await settle();
  await act(async () => { await api!.load(playlist); });
  expect(engineB.loads[0]).toMatchObject({ index: 1, position: 7 });
});

test('progress sync off: the host progressStore is used as before; neither store throws a clear error', async () => {
  const engine = new FakeEngine();
  const store = memoryStore({ book: { trackIndex: 2, positionSeconds: 3, rate: 1 } });
  mount(engine, {}, store);
  await settle();
  await act(async () => { await api!.load(playlist); });
  expect(engine.loads[0]).toMatchObject({ index: 2, position: 3 });
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(() => render(<PlayerProvider theme={theme} engineFactory={() => new FakeEngine()}><Grab /></PlayerProvider>)).toThrow('PlayerProvider needs a progressStore');
  } finally { err.mockRestore(); }
});

test('a website (awaitAccount): Listen from a chosen chapter is saved, though the account holds another place', async () => {
  const server = accountServer();
  await server.t.push([{ kind: 'listening', key: 'book', value: { trackIndex: 2, positionSeconds: 3, rate: 1 }, updatedAt: 1000 }]);
  const sync = new ProgressSync({ kv: kv(), transport: server.t, localOwner: '42', pushDelayMs: 0, awaitAccount: true });
  await sync.sync();
  const engine = new FakeEngine();
  render(<PlayerProvider theme={theme} progressSync={sync} engineFactory={() => engine}><Grab /></PlayerProvider>);
  await settle();
  await act(async () => { await api!.load(playlist, { trackIndex: 0, positionSeconds: 0 }); });
  await act(async () => { api!.play(); });
  await act(async () => { engine.tick(6); });
  await act(async () => { api!.pause(); });
  await act(async () => { await sync.sync(); });
  expect(server.rows.get('listening|book')?.value).toEqual({ trackIndex: 0, positionSeconds: 6, rate: 1 });
});

it('a chapter picked in the player counts as chosen; the player moving on by itself does not', async () => {
  const engine = new FakeEngine(); const begun = jest.fn();
  mount(engine, {}, { ...memoryStore(), begun } as ReturnType<typeof memoryStore>); await settle();
  await act(async () => { await api!.load(playlist); });
  await act(async () => { await api!.play(); });
  await act(async () => { engine.endTrack(); });
  await act(async () => { api!.goTo(2, 0, { automatic: true }); });
  expect(begun).not.toHaveBeenCalled();
  await act(async () => { api!.goTo(0); });
  expect(begun).toHaveBeenCalledWith('book');
  expect(engine.st.index).toBe(0);
});

it('audio the system stops keeps the exact place it stopped at', async () => {
  const engine = new FakeEngine(); const store = memoryStore();
  mount(engine, {}, store); await settle();
  await act(async () => { await api!.load(playlist); });
  await act(async () => { await api!.play(); });
  await act(async () => { engine.tick(8); });
  await act(async () => { engine.st.playing = false; engine.emit(); });
  expect(store.saves.at(-1)![1]).toMatchObject({ trackIndex: 0, positionSeconds: 8 });
});
