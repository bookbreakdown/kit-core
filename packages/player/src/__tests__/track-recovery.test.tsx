import { useEffect } from 'react';
import { act, render } from '@testing-library/react-native';
import type { Playlist, Track } from '@libraryofages/kit-core';
import { Emitter, type AudioEngine, type EngineEventName, type EngineEvents, type EngineState } from '../engine/AudioEngine';
import { PlayerProvider, usePlayer } from '../PlayerProvider';
import type { PlayerContextValue, PlayerProviderProps } from '../types';

class FakeEngine implements AudioEngine {
  st: EngineState = { index: 0, positionSeconds: 0, durationSeconds: 100, playing: false, rate: 1 };
  emitter = new Emitter();
  load = jest.fn(async (_tracks: Track[], index: number, positionSeconds: number) => {
    this.st = { ...this.st, index, positionSeconds, playing: false };
    this.emitter.emit('progress', this.st);
  });
  play = jest.fn(async () => { this.st.playing = true; this.emitter.emit('progress', this.st); });
  pause = jest.fn(async () => { this.st.playing = false; this.emitter.emit('progress', this.st); });
  async setup() {}
  async seekTo(positionSeconds: number) { this.st.positionSeconds = positionSeconds; }
  async skipTo(index: number) { this.st.index = index; }
  async setRate(rate: number) { this.st.rate = rate; this.emitter.emit('progress', this.st); }
  async setVolume() {}
  setAutoAdvance() {}
  state() { return this.st; }
  on<E extends EngineEventName>(e: E, h: (p: EngineEvents[E]) => void) { return this.emitter.on(e, h); }
  destroy() {}
  fail(message = 'expired URL') { this.emitter.emit('error', { message }); }
}
const tracks: Track[] = [0, 1].map((index) => ({ id: String(index), index, title: `Chapter ${index}`, source: { kind: 'url', url: `https://old/${index}.mp3` }, durationSeconds: 100, backMatter: false }));
const fresh = tracks.map((t) => ({ ...t, source: { kind: 'url' as const, url: `https://new/${t.index}.mp3` } }));
const playlist: Playlist = { id: 'book', title: 'Book', tracks, finishTrackIndex: 1 };
const theme = { name: 't', colors: { background: 'white', text: 'black', muted: 'gray', accent: 'blue', surface: 'white', border: 'gray' }, fonts: { serif: 'serif', sans: 'sans' } };
let api: PlayerContextValue;
function Grab() { const p = usePlayer(); useEffect(() => { api = p; }); return null; }
async function mount(extra: Partial<PlayerProviderProps> = {}, playing = true) {
  const engine = new FakeEngine();
  const view = render(<PlayerProvider theme={theme} progressStore={{ load: async () => null, save: async () => {} }} engineFactory={() => engine} {...extra}><Grab /></PlayerProvider>);
  await act(async () => { await api.load(playlist, { trackIndex: 1, positionSeconds: 23.456 }); });
  if (playing) await act(async () => { api.play(); });
  return { engine, ...view };
}
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

test('dead URL refresh replaces tracks and resumes the same index, exact position and rate', async () => {
  const onTrackError = jest.fn(async () => fresh);
  const { engine } = await mount({ onTrackError });
  await act(async () => { api.setRate(1.5); engine.fail(); });
  await flush();
  expect(onTrackError).toHaveBeenCalledWith({ track: tracks[1], index: 1, positionMs: 23456, message: 'expired URL' });
  expect(engine.load).toHaveBeenLastCalledWith(fresh, 1, 23.456);
  expect(engine.st).toMatchObject({ playing: true, rate: 1.5, index: 1, positionSeconds: 23.456 });
  expect(api.playlist?.tracks).toEqual(fresh);
});

test('a paused listener remains paused after recovery', async () => {
  const { engine } = await mount({ onTrackError: async () => fresh }, false);
  await act(async () => { engine.fail(); }); await flush();
  expect(engine.st.playing).toBe(false);
  expect(engine.play).not.toHaveBeenCalled();
});

test('duplicate errors call the hook once, replacement failure surfaces without retry', async () => {
  let finish!: (tracks: Track[]) => void;
  const onTrackError = jest.fn(() => new Promise<Track[]>((r) => { finish = r; }));
  const { engine } = await mount({ onTrackError });
  await act(async () => { engine.fail(); engine.fail(); });
  expect(onTrackError).toHaveBeenCalledTimes(1);
  await act(async () => { finish(fresh); }); await flush();
  await act(async () => { engine.fail('replacement also dead'); });
  expect(onTrackError).toHaveBeenCalledTimes(1);
  expect(api.error).toBe('replacement also dead');
  expect(engine.st.playing).toBe(false);
});

test.each(['null', 'throw'])('a %s refresh result surfaces the error and stops', async (mode) => {
  const { engine } = await mount({ onTrackError: async () => { if (mode === 'throw') throw new Error('refresh unavailable'); return null; } });
  await act(async () => { engine.fail(); }); await flush();
  expect(api.error).toBe(mode === 'throw' ? 'refresh unavailable' : 'expired URL');
  expect(engine.load).toHaveBeenCalledTimes(1);
  expect(engine.st.playing).toBe(false);
});

test('an engine that emits an error while loading replacement does not resume or recurse', async () => {
  const onTrackError = jest.fn(async () => fresh);
  const { engine } = await mount({ onTrackError });
  engine.load.mockImplementationOnce(async () => { engine.fail('load failed'); });
  await act(async () => { engine.fail(); }); await flush();
  expect(api.error).toBe('load failed');
  expect(engine.play).toHaveBeenCalledTimes(1);
  expect(onTrackError).toHaveBeenCalledTimes(1);
});

test('loading another playlist invalidates a pending refresh', async () => {
  let finish!: (tracks: Track[]) => void;
  const { engine } = await mount({ onTrackError: () => new Promise((r) => { finish = r; }) });
  await act(async () => { engine.fail(); await api.load({ ...playlist, id: 'other' }); });
  await act(async () => { finish(fresh); }); await flush();
  expect(engine.load).toHaveBeenCalledTimes(2);
  expect(api.playlist?.id).toBe('other');
});

test('without the hook an engine error keeps legacy behavior and state shape', async () => {
  const { engine } = await mount();
  const before = api;
  await act(async () => { engine.fail(); }); await flush();
  expect(api).toBe(before);
  expect(api).not.toHaveProperty('error');
  expect(engine.load).toHaveBeenCalledTimes(1);
});


test('pause during refresh wins over the original playing state', async () => {
  let finish!: (tracks: Track[]) => void;
  const { engine } = await mount({ onTrackError: () => new Promise((r) => { finish = r; }) });
  await act(async () => { engine.fail(); api.pause(); });
  await act(async () => { finish(fresh); }); await flush();
  expect(engine.st.playing).toBe(false);
  expect(engine.play).toHaveBeenCalledTimes(1);
});

test('refreshed sources pass through the host local resolver', async () => {
  const resolveSource = jest.fn(async () => ({ kind: 'file' as const, path: 'file:///download.mp3' }));
  const { engine } = await mount({ onTrackError: async () => fresh, resolveSource });
  await act(async () => { engine.fail(); }); await flush();
  expect(resolveSource).toHaveBeenCalledTimes(4);
  expect(engine.load.mock.calls[1][0][1].source).toEqual({ kind: 'file', path: 'file:///download.mp3' });
});

test('close invalidates an in-flight refresh and a new load clears an old error', async () => {
  let finish!: (tracks: Track[]) => void;
  const { engine } = await mount({ onTrackError: () => new Promise((r) => { finish = r; }) });
  await act(async () => { engine.fail(); await api.close(); });
  await act(async () => { finish(fresh); }); await flush();
  expect(api.playlist).toBeNull();
  expect(engine.load).toHaveBeenCalledTimes(1);
});

// --- Sentio 505: link renewal at stream start, on seek, after long pauses, and entitlement refusals -------------------------

test('a link that is already dead at stream start is renewed and starts playing at the saved place', async () => {
  const onTrackError = jest.fn(async () => fresh);
  const { engine } = await mount({ onTrackError }, false);
  engine.play.mockImplementationOnce(async () => { engine.fail('403 at start'); });
  await act(async () => { api.play(); }); await flush();
  expect(onTrackError).toHaveBeenCalledTimes(1);
  expect(engine.load).toHaveBeenLastCalledWith(fresh, 1, 23.456);
  expect(engine.st.playing).toBe(true);
  expect(api.error ?? null).toBeNull();
});

test('a seek into an unbuffered range whose request fails resumes at the seek target, not the old place', async () => {
  const onTrackError = jest.fn(async () => fresh);
  const { engine } = await mount({ onTrackError });
  await act(async () => { api.seek(80); engine.fail('403 on range'); }); await flush();
  expect(onTrackError.mock.calls[0][0]).toMatchObject({ index: 1, positionMs: 80000 });
  expect(engine.load).toHaveBeenLastCalledWith(fresh, 1, 80);
  expect(engine.st).toMatchObject({ playing: true, index: 1, positionSeconds: 80 });
});

test('a seek while paused that fails is renewed and stays paused at the target', async () => {
  const { engine } = await mount({ onTrackError: async () => fresh }, false);
  await act(async () => { api.seek(60); engine.fail('403 on range'); }); await flush();
  expect(engine.load).toHaveBeenLastCalledWith(fresh, 1, 60);
  expect(engine.st.playing).toBe(false);
});

test('an engine whose play() rejects after a long pause goes through the same renewal', async () => {
  const onTrackError = jest.fn(async () => fresh);
  const { engine } = await mount({ onTrackError }, false);
  engine.play.mockImplementationOnce(async () => { throw new Error('expired while paused'); });
  await act(async () => { api.play(); }); await flush();
  expect(onTrackError).toHaveBeenCalledWith(expect.objectContaining({ message: 'expired while paused', positionMs: 23456 }));
  expect(engine.st.playing).toBe(true);
});

test('the renewed link may expire again after a long pause: one more renewal, never a loop', async () => {
  const now = jest.spyOn(Date, 'now');
  let clock = 1_000_000; now.mockImplementation(() => clock);
  const second = tracks.map((t) => ({ ...t, source: { kind: 'url' as const, url: `https://newer/${t.index}.mp3` } }));
  const onTrackError = jest.fn().mockResolvedValueOnce(fresh).mockResolvedValueOnce(second);
  const { engine } = await mount({ onTrackError });
  await act(async () => { engine.fail(); }); await flush();
  await act(async () => { api.pause(); });
  clock += 24 * 3600 * 1000; // a day later the renewed link has expired too
  await act(async () => { api.play(); engine.fail('expired again'); }); await flush();
  expect(onTrackError).toHaveBeenCalledTimes(2);
  expect(engine.load).toHaveBeenLastCalledWith(second, 1, 23.456);
  expect(engine.st.playing).toBe(true);
  // the second renewed link dies at once: terminal, no third call
  await act(async () => { engine.fail('dead'); }); await flush();
  expect(onTrackError).toHaveBeenCalledTimes(2);
  expect(api.error).toBe('dead');
  now.mockRestore();
});

test('real playback progress past the renewed place restores the renewal budget', async () => {
  const onTrackError = jest.fn(async () => fresh);
  const { engine } = await mount({ onTrackError });
  await act(async () => { engine.fail(); }); await flush();
  await act(async () => { engine.st.positionSeconds += 5; engine.emitter.emit('progress', { ...engine.st }); });
  await act(async () => { engine.fail('rotated again'); }); await flush();
  expect(onTrackError).toHaveBeenCalledTimes(2);
  expect(api.error ?? null).toBeNull();
  expect(engine.st.playing).toBe(true);
});

test('the queue survives renewal: the full refreshed playlist replaces the old one, same order and index', async () => {
  const { engine } = await mount({ onTrackError: async () => fresh });
  await act(async () => { engine.fail(); }); await flush();
  expect(api.playlist?.id).toBe('book');
  expect(api.playlist?.tracks.map((t) => t.id)).toEqual(['0', '1']);
  expect(api.index).toBe(1);
});

test('an entitlement refusal during renewal asks for the offer instead of showing an error', async () => {
  const onOfferRequired = jest.fn();
  const locked = fresh.map((t) => ({ ...t, access: { state: 'locked' as const, offerKey: 'full' } }));
  const { engine } = await mount({ onTrackError: async () => locked, onOfferRequired });
  await act(async () => { engine.fail(); }); await flush();
  expect(onOfferRequired).toHaveBeenCalledWith('full', { trackId: '1', reason: 'locked' });
  expect(api.error ?? null).toBeNull();
  expect(api.preview).toMatchObject({ phase: 'offer', reason: 'locked' });
  expect(engine.st.playing).toBe(false);
  expect(engine.load).toHaveBeenCalledTimes(1);
});

test('a lapsed listener past the preview cut gets the offer at the cut, not an error', async () => {
  const onOfferRequired = jest.fn();
  const preview = fresh.map((t) => ({ ...t, access: { state: 'preview' as const, freeUntilSeconds: 10, offerKey: 'full' } }));
  const { engine } = await mount({ onTrackError: async () => preview, onOfferRequired });
  await act(async () => { engine.fail(); }); await flush();
  expect(engine.load).toHaveBeenLastCalledWith(preview, 1, 10);
  expect(onOfferRequired).toHaveBeenCalledWith('full', { trackId: '1', reason: 'preview-ended' });
  expect(api.error ?? null).toBeNull();
  expect(engine.st.playing).toBe(false);
});

test('a seek made while the renewal is pending is where playback resumes', async () => {
  let finish!: (tracks: Track[]) => void;
  const { engine } = await mount({ onTrackError: () => new Promise<Track[]>((r) => { finish = r; }) });
  await act(async () => { engine.fail(); });
  await act(async () => { api.seek(61); });
  await act(async () => { finish(fresh); }); await flush();
  expect(engine.load).toHaveBeenLastCalledWith(fresh, 1, 61);
  expect(engine.st).toMatchObject({ playing: true, positionSeconds: 61 });
});

test('a failed renewal spends the budget: later errors in the same window surface without asking again', async () => {
  const onTrackError = jest.fn(async () => null);
  const { engine } = await mount({ onTrackError });
  await act(async () => { engine.fail(); }); await flush();
  await act(async () => { api.play(); engine.fail('still dead'); }); await flush();
  await act(async () => { api.play(); engine.fail('still dead'); }); await flush();
  expect(onTrackError).toHaveBeenCalledTimes(1);
  expect(api.error).toBe('still dead');
});

test('choosing another chapter during a renewal starts it with a fresh budget', async () => {
  let finish!: (tracks: Track[] | null) => void;
  const onTrackError = jest.fn()
    .mockImplementationOnce(() => new Promise<Track[] | null>((r) => { finish = r; }))
    .mockImplementation(async () => fresh);
  const { engine } = await mount({ onTrackError });
  await act(async () => { engine.fail(); });
  await act(async () => { api.goTo(0, 0); });
  await act(async () => { finish(null); }); await flush();
  await act(async () => { engine.fail(); }); await flush();
  expect(onTrackError).toHaveBeenCalledTimes(2);
  expect(engine.load).toHaveBeenLastCalledWith(fresh, 0, 0);
  expect(api.error).toBeNull();
});
