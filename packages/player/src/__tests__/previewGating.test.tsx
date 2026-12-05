import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { buildQueue, type ListeningPosition, type Playlist, type ProgressStore, type QueueItem, type Track } from '@libraryofages/kit-core';
import { Emitter, type AudioEngine, type EngineEventName, type EngineEvents, type EngineState } from '../engine/AudioEngine';
import { PlayerProvider, usePlayer } from '../PlayerProvider';
import { resetCommercialSessionForTests } from '../preview';
import { useListeningQueue, type ListeningQueue } from '../listeningQueue';
import type { PlayerContextValue } from '../types';
import { ecChapterPlaylist, ecQueueWorks, fixture, type EcAudio, type EcQueueItem } from '../../../kit-core/fixtures/preview/ec-adapter';

/** A scriptable engine: tests drive time and endings by hand (as player.test.tsx). Volumes and seeks are recorded. */
class FakeEngine implements AudioEngine {
  tracks: Track[] = [];
  st: EngineState = { index: 0, positionSeconds: 0, durationSeconds: 10, playing: false, rate: 1 };
  volume = 1;
  volumes: number[] = [];
  seeks: number[] = [];
  autoAdvance = true;
  loads: Array<{ tracks: Track[]; index: number; position: number }> = [];
  readonly em = new Emitter();
  async setup() {}
  async load(tracks: Track[], index: number, position: number) { this.tracks = tracks; this.loads.push({ tracks, index, position }); this.st = { ...this.st, index, positionSeconds: position, playing: false, durationSeconds: tracks[index]?.durationSeconds ?? 10 }; this.em.emit('trackChanged', { index, automatic: false }); this.emit(); }
  async play() { this.st.playing = true; this.emit(); }
  async pause() { this.st.playing = false; this.emit(); }
  async seekTo(s: number) { this.seeks.push(s); this.st.positionSeconds = s; this.emit(); }
  async skipTo(i: number, p = 0) { this.st.index = i; this.st.positionSeconds = p; this.em.emit('trackChanged', { index: i, automatic: false }); this.emit(); }
  async setRate(r: number) { this.st.rate = r; this.emit(); }
  async setVolume(v: number) { this.volume = v; this.volumes.push(v); }
  setAutoAdvance(e: boolean) { this.autoAdvance = e; }
  state() { return { ...this.st }; }
  on<E extends EngineEventName>(e: E, h: (p: EngineEvents[E]) => void) { return this.em.on(e, h); }
  destroy() {}
  emit() { this.em.emit('progress', this.state()); }
  at(seconds: number) { this.st.positionSeconds = seconds; this.emit(); }
  endTrack() {
    const i = this.st.index;
    this.em.emit('trackEnded', { index: i });
    if (i + 1 < this.tracks.length && this.autoAdvance) { this.st.index = i + 1; this.st.positionSeconds = 0; this.em.emit('trackChanged', { index: i + 1, automatic: true }); this.emit(); }
    else { this.st.playing = false; if (i + 1 >= this.tracks.length) this.em.emit('ended', { index: i }); this.emit(); }
  }
}
function memoryStore(): ProgressStore & { saves: Array<[string, ListeningPosition]> } {
  const data = new Map<string, ListeningPosition>();
  const saves: Array<[string, ListeningPosition]> = [];
  return { saves, load: async (id) => data.get(id) ?? null, save: async (id, p) => { data.set(id, p); saves.push([id, p]); } };
}
const theme = { name: 't', colors: { background: 'paper', text: 'ink', muted: 'ash', accent: 'ember', surface: 'card', border: 'line' }, fonts: { serif: 'serif', sans: 'sans' } };

// EC's real preview payload (guest GET 2026-12-01): Exodus summarized, 163.627 s free, 3 s fade, the 18.1 s commercial, offer ec-unlock.
const exodusAudio = fixture('preview/ec-v2-summary-ch1-audio.json') as EcAudio;
const exodus = ecChapterPlaylist(exodusAudio, 'Exodus · summarized version');
const exodusUnlocked = ecChapterPlaylist({ ...exodusAudio, access: { ...exodusAudio.access!, state: 'full', free_until_seconds: null, commercial: null, offer: null } }, 'Exodus · summarized version');
// The same shape at the spec's figures: Genesis summarized as it was served before EC-TONIGHT made Genesis free (194 s cut).
const genesisAudio = fixture('preview/ec-v1-summary-ch1-audio.json') as EcAudio;
const genesisPreview = ecChapterPlaylist({ ...genesisAudio, access: { ...exodusAudio.access!, free_until_seconds: 194 } }, 'Genesis · summarized version');
const CUT = 163.627;

let api: PlayerContextValue | null = null;
let queue: ListeningQueue | null = null;
function Grab() { const p = usePlayer(); useEffect(() => { api = p; }); return <Text testID="phase">{p.preview?.phase ?? '-'}</Text>; }
function mount(engine: FakeEngine, extra: Partial<React.ComponentProps<typeof PlayerProvider>> = {}, store = memoryStore(), children: React.ReactNode = null) {
  const onOfferRequired = jest.fn();
  const onPlaylistEnd = jest.fn();
  const view = render(<PlayerProvider theme={theme} progressStore={store} engineFactory={() => engine} onOfferRequired={onOfferRequired} onPlaylistEnd={onPlaylistEnd} {...extra}><Grab />{children}</PlayerProvider>);
  return { ...view, onOfferRequired, onPlaylistEnd, store };
}
const run = (fn: () => unknown) => act(async () => { await fn(); });
const advance = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => { jest.useFakeTimers(); resetCommercialSessionForTests(); api = null; queue = null; });
afterEach(() => { jest.useRealTimers(); });

describe('preview gating on EC\'s real preview payload (chunk 3c.2)', () => {
  test('163.627 s cut with a 3 s fade ending exactly at the cut, then the 18.1 s commercial, then the offer; unlock continues at the cut', async () => {
    const engine = new FakeEngine();
    const view = mount(engine);
    await run(() => api!.load(exodus, { trackIndex: 0, positionSeconds: 0 }));
    expect(engine.autoAdvance).toBe(false); // a preview track never runs on into a next track
    await run(() => api!.play());
    await run(() => engine.at(150));
    expect(api!.preview).toBeNull();
    expect(engine.volume).toBe(1);

    // The fade starts 3 s before the cut and is driven by position as well as time.
    await run(() => engine.at(CUT - 3.1));
    expect(api!.preview).toBeNull();
    await run(() => engine.at(CUT - 3));
    expect(api!.preview).toMatchObject({ phase: 'fading', cutSeconds: CUT, offerKey: 'ec-unlock' });
    await run(() => engine.at(CUT - 1.5));
    await advance(250);
    expect(engine.volume).toBeGreaterThan(0.3);
    expect(engine.volume).toBeLessThan(0.6);
    const ramp = [...engine.volumes];
    expect(ramp.every((v, i) => i === 0 || v <= ramp[i - 1])).toBe(true);

    // The cut: paused exactly at 163.627, full volume back, then the commercial plays (the offer waits for it).
    await run(() => engine.at(CUT));
    await advance(0);
    const spot = engine.loads.at(-1)!;
    expect(spot.tracks[0]).toMatchObject({ id: 'commercial:ec-unlock-v1', durationSeconds: 18.1,
      source: { kind: 'url', url: 'https://my.cleartexteditions.com/api/ec/audio/cf6a53ef6ff7e5bd4ece86871beb576e/files/commercial-v1.mp3' } });
    expect(engine.st.playing).toBe(true);
    expect(engine.volume).toBe(1);
    expect(api!.preview).toMatchObject({ phase: 'commercial', commercial: { label: 'Clear Text Editions', durationSeconds: 18.1 } });
    expect(view.getByTestId('phase').props.children).toBe('commercial');
    expect(view.onOfferRequired).not.toHaveBeenCalled();
    const narrationSaves = view.store.saves.filter(([id]) => id === exodus.id);
    expect(narrationSaves.at(-1)![1].positionSeconds).toBe(Math.floor(CUT));

    // The commercial ends: the narration is back at the cut, paused, and the offer is asked for. Nothing counts as a playlist end.
    await run(() => engine.at(18.1));
    await run(() => engine.endTrack());
    expect(engine.loads.at(-1)).toMatchObject({ index: 0, position: CUT });
    expect(engine.loads.at(-1)!.tracks[0].id).toBe(exodus.id);
    expect(engine.st.playing).toBe(false);
    expect(view.onOfferRequired).toHaveBeenCalledTimes(1);
    expect(view.onOfferRequired).toHaveBeenLastCalledWith('ec-unlock', { trackId: exodus.id, reason: 'preview-ended' });
    expect(api!.preview).toMatchObject({ phase: 'offer', reason: 'preview-ended', cutSeconds: CUT });
    expect(view.onPlaylistEnd).not.toHaveBeenCalled();
    expect(view.store.saves.some(([id]) => id.startsWith('commercial:'))).toBe(false);

    // Past the free part nothing plays: Play asks for the offer again, a seek is held at the cut.
    await run(() => api!.play());
    expect(engine.st.playing).toBe(false);
    expect(view.onOfferRequired).toHaveBeenCalledTimes(2);
    await run(() => api!.seek(500));
    expect(engine.st.positionSeconds).toBe(CUT);
    // "Not now": the offer closes, the place stays.
    await run(() => api!.dismissOffer());
    expect(api!.preview).toBeNull();
    expect(engine.st.positionSeconds).toBe(CUT);

    // The unlock: the server answers the full recording; playing resumes where the free part ended, with no cut.
    await run(() => api!.continueAfterUnlock(exodusUnlocked));
    expect(engine.loads.at(-1)).toMatchObject({ index: 0, position: CUT });
    expect(engine.st.playing).toBe(true);
    expect(engine.autoAdvance).toBe(true);
    await run(() => engine.at(300));
    expect(engine.st.playing).toBe(true);
    expect(api!.preview).toBeNull();
  });

  test('the spec\'s figures (194 s cut, 3 s fade): the fade begins at 191 s; the commercial plays once per app session, so the next cut goes straight to the offer', async () => {
    const first = new FakeEngine();
    const a = mount(first);
    await run(() => api!.load(genesisPreview, { trackIndex: 0, positionSeconds: 180 }));
    await run(() => api!.play());
    await run(() => first.at(190.9));
    expect(api!.preview).toBeNull();
    await run(() => first.at(191));
    expect(api!.preview?.phase).toBe('fading');
    await run(() => first.at(194));
    await advance(0);
    expect(first.loads.at(-1)!.tracks[0].id).toBe('commercial:ec-unlock-v1');
    a.unmount();

    // A remounted player in the same app session: no second commercial.
    const second = new FakeEngine();
    const b = mount(second);
    await run(() => api!.load(exodus, { trackIndex: 0, positionSeconds: 160 }));
    await run(() => api!.play());
    await run(() => second.at(CUT));
    await advance(0);
    expect(second.loads.some((l) => l.tracks[0].id.startsWith('commercial:'))).toBe(false);
    expect(second.st.playing).toBe(false);
    expect(b.onOfferRequired).toHaveBeenCalledWith('ec-unlock', { trackId: exodus.id, reason: 'preview-ended' });
  });

  test('a late timer never carries the audio past the cut: a jump past it stops at once and seeks back to the cut', async () => {
    const engine = new FakeEngine();
    mount(engine, { commercialPolicy: 'never' });
    await run(() => api!.load(exodus, { trackIndex: 0, positionSeconds: 160 }));
    await run(() => api!.play());
    await run(() => engine.at(161));
    expect(api!.preview?.phase).toBe('fading');
    await run(() => engine.at(164.2)); // the engine reports past the cut before the ramp finished
    await advance(0);
    expect(engine.st.playing).toBe(false);
    expect(engine.seeks.at(-1)).toBe(CUT);
    expect(engine.st.positionSeconds).toBe(CUT);
    expect(engine.volume).toBe(1);
    expect(api!.preview?.phase).toBe('offer');
  });

  test('a preview clip that ends before the cut (the file is the free share) still leads to the commercial and the offer, never to an end', async () => {
    const engine = new FakeEngine();
    const view = mount(engine);
    await run(() => api!.load(exodus, { trackIndex: 0, positionSeconds: 162 }));
    await run(() => api!.play());
    await run(() => engine.at(163.5));
    await run(() => engine.endTrack());
    await advance(0);
    expect(engine.loads.at(-1)!.tracks[0].id).toBe('commercial:ec-unlock-v1');
    await run(() => api!.skipCommercial());
    expect(api!.preview?.phase).toBe('offer');
    expect(view.onOfferRequired).toHaveBeenCalledTimes(1);
    expect(view.onPlaylistEnd).not.toHaveBeenCalled();
  });

  test('a locked recording never plays: loading it asks for the offer, and Play asks again', async () => {
    const engine = new FakeEngine();
    const view = mount(engine);
    const locked = ecChapterPlaylist({ ...exodusAudio, access: { ...exodusAudio.access!, state: 'locked', free_until_seconds: null } }, 'Exodus');
    await run(() => api!.load(locked, { trackIndex: 0, positionSeconds: 0 }));
    expect(view.onOfferRequired).toHaveBeenCalledWith('ec-unlock', { trackId: locked.id, reason: 'locked' });
    await run(() => api!.play());
    expect(engine.st.playing).toBe(false);
    expect(view.onOfferRequired).toHaveBeenCalledTimes(2);
    expect(api!.preview).toMatchObject({ phase: 'offer', reason: 'locked', cutSeconds: null });
  });
});

describe('preview gating holds under races and outside commands (review findings, chunk 3c.2)', () => {
  /** A resolver that holds the commercial's URL until released (a slow network on the spot). */
  function slowSpot() {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const resolveSource = async (src: Track['source']) => { if (src.kind === 'url' && src.url.endsWith('commercial-v1.mp3')) await gate; return src; };
    return { resolveSource, release: () => release() };
  }

  test('Skip while the commercial is still loading: the spot never starts under the offer; the narration is back at the cut', async () => {
    const engine = new FakeEngine();
    const slow = slowSpot();
    const view = mount(engine, { resolveSource: slow.resolveSource });
    await run(() => api!.load(exodus, { trackIndex: 0, positionSeconds: 162 }));
    await run(() => api!.play());
    await run(() => engine.at(CUT));
    await advance(0);
    expect(api!.preview?.phase).toBe('commercial');
    await run(() => api!.skipCommercial());
    await run(() => { slow.release(); });
    await advance(0);
    await advance(0);
    expect(engine.st.playing).toBe(false);
    expect(engine.loads.at(-1)).toMatchObject({ index: 0, position: CUT });
    expect(engine.loads.at(-1)!.tracks[0].id).toBe(exodus.id);
    expect(api!.preview?.phase).toBe('offer');
    expect(view.onOfferRequired).toHaveBeenCalledTimes(1);
  });

  test('a host load while the commercial is still loading: the spot stays silent and never ends anyone\'s playlist', async () => {
    const engine = new FakeEngine();
    const slow = slowSpot();
    const view = mount(engine, { resolveSource: slow.resolveSource });
    const ended = jest.fn();
    await run(() => api!.load(exodus, { trackIndex: 0, positionSeconds: 162 }));
    await run(() => { api!.onEnded(ended); });
    await run(() => api!.play());
    await run(() => engine.at(CUT));
    await advance(0);
    let next: Promise<void> = Promise.resolve();
    await run(() => { next = api!.load(exodusUnlocked, { trackIndex: 0, positionSeconds: 10 }); });
    await run(() => { slow.release(); });
    await run(() => next);
    await advance(0);
    expect(engine.loads.at(-1)).toMatchObject({ index: 0, position: 10 });
    expect(engine.loads.at(-1)!.tracks[0].access).toEqual({ state: 'free', fadeSeconds: 3 });
    expect(engine.st.playing).toBe(false);
    expect(api!.preview).toBeNull();
    expect(view.onPlaylistEnd).not.toHaveBeenCalled();
    expect(ended).not.toHaveBeenCalled();
  });

  test('a lock-screen Play past the cut (the engine started without the player): stopped at once, held at the cut, offer again', async () => {
    const engine = new FakeEngine();
    const view = mount(engine, { commercialPolicy: 'never' });
    await run(() => api!.load(exodus, { trackIndex: 0, positionSeconds: 162 }));
    await run(() => api!.play());
    await run(() => engine.at(CUT));
    await advance(0);
    expect(view.onOfferRequired).toHaveBeenCalledTimes(1);
    await run(() => api!.dismissOffer());
    // The native playback service plays and the engine runs on.
    await run(() => { engine.st.playing = true; engine.at(CUT + 2); });
    await advance(0);
    expect(engine.st.playing).toBe(false);
    expect(engine.st.positionSeconds).toBe(CUT);
    expect(view.onOfferRequired).toHaveBeenCalledTimes(2);
    // From before the cut (a lock-screen seek back, then play) the free part plays again and the cut applies afresh.
    await run(() => { engine.st.playing = true; engine.at(100); });
    expect(api!.preview).toBeNull();
    await run(() => engine.at(CUT));
    await advance(0);
    expect(engine.st.playing).toBe(false);
    expect(view.onOfferRequired).toHaveBeenCalledTimes(3);
  });

  test('the commercial plays at normal speed and never uses up an end-of-chapter sleep timer; the listener\'s speed comes back', async () => {
    const engine = new FakeEngine();
    mount(engine);
    await run(() => api!.load(exodus, { trackIndex: 0, positionSeconds: 162 }));
    await run(() => api!.setRate(2));
    await run(() => api!.setSleepTimer('end-of-chapter'));
    await run(() => api!.play());
    await run(() => engine.at(CUT));
    await advance(0);
    expect(engine.loads.at(-1)!.tracks[0].id).toBe('commercial:ec-unlock-v1');
    expect(engine.st.rate).toBe(1);
    await run(() => engine.endTrack());
    expect(api!.sleepTimer.setting).toBe('end-of-chapter');
    expect(engine.loads.at(-1)!.tracks[0].id).toBe(exodus.id);
    expect(engine.st.rate).toBe(2);
  });
});

describe('listening queues on the player (chunk 3c.2)', () => {
  const q = (mode: string) => fixture(`queue/ec-listening-queue-${mode}.json`).items as EcQueueItem[];
  const works = ecQueueWorks(q('summaries'), q('books'));
  // Each ready item plays its first chapter; Exodus summarized carries the real preview access.
  const playlistFor = async (item: QueueItem): Promise<Playlist | null> => {
    if (item.editionId === 'ed_ec_v2-summary') return exodus;
    const id = `ec:${item.editionId}:1`;
    return { id, title: item.title, finishTrackIndex: 0, tracks: [{ id, index: 0, title: item.title, source: { kind: 'url', url: `https://example.test/${item.editionId}.mp3` }, durationSeconds: 600, backMatter: false }] };
  };
  function Q({ items }: { items: QueueItem[] }) { const qq = useListeningQueue({ items, playlistFor }); useEffect(() => { queue = qq; }); return null; }

  test('summary-then-book: Genesis summarized → Genesis → Exodus summarized (a preview: its cut does not advance) → after the unlock, Exodus\'s coming-soon stub → Leviticus summarized', async () => {
    const engine = new FakeEngine();
    mount(engine, {}, memoryStore(), <Q items={buildQueue('summary-then-book', works)} />);
    let started: QueueItem | null = null;
    await run(async () => { started = await queue!.start(); });
    expect(started!.key).toBe('bk_ec_v1:summary');
    expect(engine.loads.at(-1)!.tracks[0].id).toBe('ec:ed_ec_v1-summary:1');
    expect(engine.st.playing).toBe(true);
    await run(() => engine.endTrack());
    expect(queue!.current!.key).toBe('bk_ec_v1:book');
    await run(() => engine.endTrack());
    expect(queue!.current!.key).toBe('bk_ec_v2:summary');

    // The preview's cut is not an end: the queue stays on Exodus summarized while the offer is up.
    await run(() => engine.at(CUT));
    await advance(0);
    await run(() => engine.endTrack()); // the commercial's end
    expect(api!.preview?.phase).toBe('offer');
    expect(queue!.current!.key).toBe('bk_ec_v2:summary');

    // Unlocked, it plays on to its genuine end; Exodus (the book) is coming soon, so its stub plays; then Leviticus summarized.
    await run(() => api!.continueAfterUnlock(exodusUnlocked));
    await run(() => engine.endTrack());
    expect(queue!.current!.key).toBe('bk_ec_v2:book');
    expect(engine.loads.at(-1)!.tracks[0]).toMatchObject({ id: 'queue-stub:bk_ec_v2:book', durationSeconds: 6.288 });
    await run(() => engine.endTrack());
    expect(queue!.current!.key).toBe('bk_ec_v3:summary');
  });

  test('book-only: Genesis → the Exodus stub → the next recorded book; the end of the queue is reported', async () => {
    const engine = new FakeEngine();
    const items = buildQueue('book-only', works);
    mount(engine, {}, memoryStore(), <Q items={items} />);
    await run(() => queue!.start());
    expect(queue!.current!.key).toBe('bk_ec_v1:book');
    await run(() => engine.endTrack());
    expect(queue!.current!.key).toBe('bk_ec_v2:book');
    await run(() => engine.endTrack());
    expect(queue!.current!.key).toBe(items[2].key);
    await run(() => queue!.start(items[items.length - 1].key));
    await run(() => engine.endTrack());
    expect(queue!.ended).toBe(true);
  });
});
