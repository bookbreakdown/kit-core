/**
 * Continuous Bible navigation, Chunk 7: the player's additive host controls. Every prop here is optional; the first
 * test renders the player with none of them and asserts today's controls and behaviour.
 */
import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { ListeningPosition, Playlist, ProgressStore, Track } from '@libraryofages/kit-core';
import { Emitter, type AudioEngine, type EngineEventName, type EngineEvents, type EngineState } from '../engine/AudioEngine';
import { PlayerProvider, usePlayer } from '../PlayerProvider';
import { FullPlayerSheet } from '../ui/FullPlayerSheet';
import { MiniPlayer } from '../ui/MiniPlayer';
import type { PlayerContextValue, SkipContext } from '../types';

/** A scriptable engine (as in player.test.tsx): tests drive time and endings by hand. */
class FakeEngine implements AudioEngine {
  tracks: Track[] = [];
  st: EngineState = { index: 0, positionSeconds: 0, durationSeconds: 100, playing: false, rate: 1 };
  autoAdvance = true;
  loads: Array<{ index: number; position: number }> = [];
  seeks: number[] = [];
  readonly em = new Emitter();
  async setup() {}
  async load(tracks: Track[], index: number, position: number) { this.tracks = tracks; this.loads.push({ index, position }); this.st = { ...this.st, index, positionSeconds: position, durationSeconds: tracks[index]?.durationSeconds ?? 100 }; this.em.emit('trackChanged', { index, automatic: false }); this.emit(); }
  async play() { this.st.playing = true; this.emit(); }
  async pause() { this.st.playing = false; this.emit(); }
  async seekTo(s: number) { this.seeks.push(s); this.st.positionSeconds = Math.min(s, this.st.durationSeconds); this.emit(); }
  async skipTo(i: number, p = 0) { this.st.index = i; this.st.positionSeconds = p; this.st.durationSeconds = this.tracks[i]?.durationSeconds ?? 100; this.em.emit('trackChanged', { index: i, automatic: false }); this.emit(); }
  async setRate(r: number) { this.st.rate = r; this.emit(); }
  async setVolume() {}
  setAutoAdvance(e: boolean) { this.autoAdvance = e; }
  state() { return { ...this.st }; }
  on<E extends EngineEventName>(e: E, h: (p: EngineEvents[E]) => void) { return this.em.on(e, h); }
  destroy() {}
  emit() { this.em.emit('progress', this.state()); }
  tick(seconds: number) { this.st.positionSeconds += seconds; this.emit(); }
  endTrack() {
    const i = this.st.index;
    this.em.emit('trackEnded', { index: i });
    if (i + 1 < this.tracks.length && this.autoAdvance) { this.st.index = i + 1; this.st.positionSeconds = 0; this.st.durationSeconds = this.tracks[i + 1].durationSeconds; this.em.emit('trackChanged', { index: i + 1, automatic: true }); this.emit(); }
    else if (i + 1 >= this.tracks.length) { this.st.playing = false; this.em.emit('ended', { index: i }); this.emit(); }
  }
}

const memoryStore = (): ProgressStore => {
  const data = new Map<string, ListeningPosition>();
  return { load: async (id) => data.get(id) ?? null, save: async (id, p) => { data.set(id, p); } };
};
const theme = { name: 't', colors: { background: 'paper', text: 'ink', muted: 'ash', accent: 'ember', surface: 'card', border: 'line' }, fonts: { serif: 'serif', sans: 'sans' } };
const track = (id: string, i: number, extra: Partial<Track> = {}): Track => ({ id, index: i, title: `Track ${id}`, source: { kind: 'url', url: `cdn://${id}.mp3` }, durationSeconds: 100, backMatter: false, ...extra });
const three: Playlist = { id: 'book', title: 'Book', tracks: [track('a', 0), track('b', 1), track('c', 2)], finishTrackIndex: 2 };
const one: Playlist = { id: 'genesis-summary', title: 'Genesis', tracks: [track('s', 0)], finishTrackIndex: 0 };

let api: PlayerContextValue | null = null;
function Grab() { const p = usePlayer(); useEffect(() => { api = p; }); return <Text testID="pos">{`${p.index}:${p.positionSeconds}`}</Text>; }

function mount(engine: FakeEngine, extra: Partial<React.ComponentProps<typeof PlayerProvider>> = {}, mini: Partial<React.ComponentProps<typeof MiniPlayer>> = {}, full: { showChapters?: boolean } = {}) {
  return render(
    <PlayerProvider theme={theme} progressStore={memoryStore()} engineFactory={() => engine} {...extra}>
      <Grab />
      <MiniPlayer theme={theme} {...mini} />
      <FullPlayerSheet theme={theme} {...full} />
    </PlayerProvider>,
  );
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const at = async (engine: FakeEngine, seconds: number) => act(async () => { engine.st.positionSeconds = seconds; engine.emit(); });

beforeEach(() => { api = null; });

test('defaults unchanged: no new props keeps today\'s controls, in-playlist Next/Previous, back 15; forward is now 30 (spec)', async () => {
  const engine = new FakeEngine();
  const ui = mount(engine);
  await settle();
  await act(async () => { await api!.load(three, { trackIndex: 0, positionSeconds: 0 }); });
  // the mini strip: today's back button, no forward button, playlist title as the second line
  await waitFor(() => expect(ui.getByTestId('mini-player')).toBeTruthy());
  expect(ui.getByTestId('mini-back15')).toBeTruthy();
  expect(ui.queryByTestId('mini-fwd')).toBeNull();
  expect(ui.getByTestId('mini-title').props.children).toBe('Track a');
  expect(ui.getByTestId('mini-sub').props.children).toBe('Book');
  expect(ui.queryByTestId('mini-notice')).toBeNull();
  await act(async () => { api!.setExpanded(true); });
  for (const id of ['player-prev', 'player-back15', 'player-toggle', 'player-fwd15', 'player-next', 'player-speed', 'player-sleep', 'player-chapters']) expect(ui.getByTestId(id)).toBeTruthy();
  expect(ui.getByTestId('player-book').props.children).toBe('Book');
  expect(ui.getByTestId('player-title').props.children).toBe('Track a');
  expect(ui.queryByTestId('player-notice')).toBeNull();
  // Next / Previous move inside the playlist
  fireEvent.press(ui.getByTestId('player-next'));
  await settle();
  expect(engine.st.index).toBe(1);
  fireEvent.press(ui.getByTestId('player-prev'));
  await settle();
  expect(engine.st.index).toBe(0);
  // back 15 seeks −15; forward seeks +30 (today's +15 became the spec's 30)
  await at(engine, 50);
  fireEvent.press(ui.getByTestId('player-back15'));
  await settle();
  expect(engine.st.positionSeconds).toBe(35);
  fireEvent.press(ui.getByTestId('player-fwd15'));
  await settle();
  expect(engine.st.positionSeconds).toBe(65);
  // today's remaining figure: -mm:ss left in the track
  expect(ui.getByTestId('time-remaining').props.children).toBe('-0:35');
  // Next at the end of the playlist with no host: nothing happens, as today
  await act(async () => { api!.goTo(2); });
  fireEvent.press(ui.getByTestId('player-next'));
  await settle();
  expect(engine.st.index).toBe(2);
});

test('Next at the end of a one-track playlist calls onSkipNext (button, lock screen, forward skip past the end)', async () => {
  const engine = new FakeEngine();
  const calls: SkipContext[] = [];
  const prev: SkipContext[] = [];
  const ui = mount(engine, { onSkipNext: (c) => calls.push(c), onSkipPrevious: (c) => prev.push(c) });
  await settle();
  await act(async () => { await api!.load(one, { trackIndex: 0, positionSeconds: 10 }); });
  await act(async () => { api!.setExpanded(true); });
  fireEvent.press(ui.getByTestId('player-next'));
  await settle();
  expect(calls).toEqual([{ playlistId: 'genesis-summary', index: 0, positionSeconds: 10, source: 'control' }]);
  expect(engine.st.index).toBe(0);
  await act(async () => { engine.em.emit('remote', { type: 'next' }); });
  expect(calls[1].source).toBe('remote');
  await at(engine, 90);
  fireEvent.press(ui.getByTestId('player-fwd15'));
  await settle();
  expect(calls[2]).toMatchObject({ source: 'jump', positionSeconds: 90 });
  // Previous: more than 3 s in restarts the track; at the start the host decides
  fireEvent.press(ui.getByTestId('player-prev'));
  await settle();
  expect(engine.st.positionSeconds).toBe(0);
  expect(prev).toHaveLength(0);
  fireEvent.press(ui.getByTestId('player-prev'));
  await settle();
  expect(prev).toEqual([{ playlistId: 'genesis-summary', index: 0, positionSeconds: 0, source: 'control' }]);
});

test('a clipped track starts at startSeconds, shows clip-relative times, and fires ended at endSeconds', async () => {
  const engine = new FakeEngine();
  const ended: string[] = [];
  let playlistEnds = 0;
  const clipped: Playlist = { id: 'esther-extract', title: 'Esther', tracks: [track('x', 0, { clip: { startSeconds: 20, endSeconds: 40 } })], finishTrackIndex: 0 };
  const ui = mount(engine, { onPlaylistEnd: () => { playlistEnds += 1; } });
  await settle();
  const off = api!.onEnded((id) => ended.push(id));
  await act(async () => { await api!.load(clipped, { trackIndex: 0, positionSeconds: 0 }); });
  expect(engine.loads[0]).toEqual({ index: 0, position: 20 });
  await act(async () => { api!.setExpanded(true); api!.play(); });
  await at(engine, 25);
  expect(ui.getByTestId('time-elapsed').props.children).toBe('0:05');
  expect(ui.getByTestId('time-remaining').props.children).toBe('-0:15');
  // a seek before the clip lands on its start
  await act(async () => { api!.seek(3); });
  expect(engine.st.positionSeconds).toBe(20);
  await at(engine, 39);
  expect(playlistEnds).toBe(0);
  await at(engine, 40);
  expect(playlistEnds).toBe(1);
  expect(ended).toEqual(['esther-extract']);
  expect(engine.st.playing).toBe(false);
  // further progress past the end never repeats the end path
  await at(engine, 41);
  expect(playlistEnds).toBe(1);
  off();
});

test('a clip end inside a playlist continues to the next track; autoplay into a clipped track starts at its clip', async () => {
  const engine = new FakeEngine();
  const pl: Playlist = { id: 'mix', title: 'Mix', tracks: [track('a', 0, { clip: { startSeconds: 10, endSeconds: 30 } }), track('b', 1), track('c', 2, { clip: { startSeconds: 50, endSeconds: 60 } })], finishTrackIndex: 2 };
  mount(engine);
  await settle();
  await act(async () => { await api!.load(pl, { trackIndex: 0, positionSeconds: 0 }); });
  await act(async () => { api!.play(); });
  await at(engine, 30);
  expect(engine.st.index).toBe(1);
  expect(engine.st.positionSeconds).toBe(0);
  expect(engine.st.playing).toBe(true);
  await act(async () => { engine.endTrack(); });
  expect(engine.st.index).toBe(2);
  expect(engine.st.positionSeconds).toBe(50);
});

test('artwork never renders an empty box when a fallback exists: a failing or missing image falls back to the host\'s art', async () => {
  const engine = new FakeEngine();
  const pl: Playlist = { id: 'art', title: 'Art', tracks: [track('a', 0, { artworkUrl: 'cdn://broken.jpg' }), track('b', 1)], finishTrackIndex: 1 };
  const ui = mount(engine, { artworkFallbackUrl: 'app://book-art.png' });
  await settle();
  await act(async () => { await api!.load(pl, { trackIndex: 0, positionSeconds: 0 }); });
  await waitFor(() => expect(ui.getByTestId('mini-artwork-image')).toBeTruthy());
  expect(ui.getByTestId('mini-artwork-image').props.source.uri).toBe('cdn://broken.jpg');
  fireEvent(ui.getByTestId('mini-artwork-image'), 'error', {});
  expect(ui.getByTestId('mini-artwork-image').props.source.uri).toBe('app://book-art.png');
  // a track with no artwork at all shows the host's art at once, in both players
  await act(async () => { api!.goTo(1); });
  expect(ui.getByTestId('mini-artwork-image').props.source.uri).toBe('app://book-art.png');
  await act(async () => { api!.setExpanded(true); });
  expect(ui.getByTestId('player-artwork-image').props.source.uri).toBe('app://book-art.png');
});

test('displayTitle is shown whole, never joined with the playlist title', async () => {
  const engine = new FakeEngine();
  const pl: Playlist = { id: 'gen', title: 'Genesis', tracks: [track('s', 0, { title: 'Genesis, summarized', displayTitle: 'Genesis · Summary' })], finishTrackIndex: 0 };
  const ui = mount(engine);
  await settle();
  await act(async () => { await api!.load(pl, { trackIndex: 0, positionSeconds: 0 }); });
  await waitFor(() => expect(ui.getByTestId('mini-title')).toBeTruthy());
  expect(ui.getByTestId('mini-title').props.children).toBe('Genesis · Summary');
  expect(ui.queryByTestId('mini-sub')).toBeNull();
  await act(async () => { api!.setExpanded(true); });
  expect(ui.getByTestId('player-title').props.children).toBe('Genesis · Summary');
  expect(ui.getByTestId('player-book').props.children).toBe('');
  expect(ui.queryByText(/Genesis, summarized/)).toBeNull();
});

test('skip buttons are circular icons with screen-reader labels; the forward amount is configurable; one remaining figure in both players', async () => {
  const engine = new FakeEngine();
  const remainingLabel = jest.fn(({ trackRemainingSeconds }: { trackRemainingSeconds: number }) => `${Math.round(trackRemainingSeconds)} s left in book`);
  const ui = mount(engine, { skipForwardSeconds: 10, remainingLabel }, { showSkipForward: true });
  await settle();
  await act(async () => { await api!.load(three, { trackIndex: 0, positionSeconds: 40 }); });
  await waitFor(() => expect(ui.getByTestId('mini-player')).toBeTruthy());
  expect(ui.getByLabelText('Back 15 seconds')).toBeTruthy();
  expect(ui.getByLabelText('Forward 10 seconds')).toBeTruthy();
  expect(ui.getByTestId('mini-sub').props.children).toBe('Book · 60 s left in book');
  fireEvent.press(ui.getByTestId('mini-fwd'));
  await settle();
  expect(engine.st.positionSeconds).toBe(50);
  await act(async () => { api!.setExpanded(true); });
  expect(ui.getByTestId('player-back15').props.accessibilityLabel).toBe('Back 15 seconds');
  expect(ui.getByTestId('player-fwd15').props.accessibilityLabel).toBe('Forward 10 seconds');
  expect(ui.getByTestId('time-remaining').props.children).toBe('50 s left in book');
  // no bare "-15" / "+15" text anywhere
  expect(ui.queryByText('−15')).toBeNull();
  expect(ui.queryByText('+15')).toBeNull();
});

test('the default player labels its icons "Back 15 seconds" and "Forward 30 seconds"', async () => {
  const engine = new FakeEngine();
  const ui = mount(engine, {}, { showSkipForward: true });
  await settle();
  await act(async () => { await api!.load(three); });
  await waitFor(() => expect(ui.getByTestId('mini-fwd')).toBeTruthy());
  expect(ui.getByTestId('mini-back15').props.accessibilityLabel).toBe('Back 15 seconds');
  expect(ui.getByTestId('mini-fwd').props.accessibilityLabel).toBe('Forward 30 seconds');
});

test('the notice slot renders above the controls without blocking them, and the host removes it', async () => {
  const engine = new FakeEngine();
  const Host = ({ notice }: { notice: React.ReactNode }) => (
    <PlayerProvider theme={theme} progressStore={memoryStore()} engineFactory={() => engine} notice={notice}>
      <Grab />
      <MiniPlayer theme={theme} />
      <FullPlayerSheet theme={theme} />
    </PlayerProvider>
  );
  const ui = render(<Host notice={<Text>Now playing Exodus</Text>} />);
  await settle();
  await act(async () => { await api!.load(three); });
  await waitFor(() => expect(ui.getByTestId('mini-notice')).toBeTruthy());
  expect(ui.getByText('Now playing Exodus')).toBeTruthy();
  expect(ui.getByTestId('mini-notice').props.pointerEvents).toBe('box-none');
  // the controls under it still work
  fireEvent.press(ui.getByTestId('mini-toggle'));
  await settle();
  expect(engine.st.playing).toBe(true);
  await act(async () => { api!.setExpanded(true); });
  expect(ui.getByTestId('player-notice').props.pointerEvents).toBe('box-none');
  fireEvent.press(ui.getByTestId('player-next'));
  await settle();
  expect(engine.st.index).toBe(1);
  ui.rerender(<Host notice={null} />);
  expect(ui.queryByTestId('player-notice')).toBeNull();
  expect(ui.queryByText('Now playing Exodus')).toBeNull();
});

test('showChapters={false} drops the Chapters button from the mini and full player (a host table of contents replaces it)', async () => {
  const engine = new FakeEngine();
  const ui = mount(engine, {}, { listeningControls: true, showChapters: false }, { showChapters: false });
  await settle();
  await act(async () => { await api!.load(three, { trackIndex: 0, positionSeconds: 0 }); });
  await waitFor(() => expect(ui.getByTestId('mini-player')).toBeTruthy());
  expect(ui.getByTestId('mini-speed')).toBeTruthy();
  expect(ui.queryByTestId('mini-chapters')).toBeNull();
  await act(async () => { api!.setExpanded(true, 'chapters'); });
  expect(ui.getByTestId('player-sleep')).toBeTruthy();
  expect(ui.queryByTestId('player-chapters')).toBeNull();
  expect(ui.queryByTestId('chapter-list')).toBeNull();
});

test('onTrackEnd: the host decides every natural track end (engine advance off); declined → the next track as before', async () => {
  const engine = new FakeEngine();
  const ends: number[] = [];
  let take = true;
  const onPlaylistEnd = jest.fn();
  mount(engine, { onTrackEnd: (c) => { ends.push(c.index); return take; }, onPlaylistEnd });
  await settle();
  await act(async () => { await api!.load(three, { trackIndex: 0, positionSeconds: 0 }); });
  expect(engine.autoAdvance).toBe(false);
  await act(async () => { api!.play(); });
  // taken: the player stays put (the host moves it)
  await act(async () => { engine.endTrack(); });
  expect(ends).toEqual([0]);
  expect(engine.st.index).toBe(0);
  // declined: the player moves to the next track and plays, as without the prop
  take = false;
  await act(async () => { api!.goTo(1); });
  await settle();
  await act(async () => { engine.endTrack(); });
  await settle();
  expect(ends).toEqual([0, 1]);
  expect(engine.st.index).toBe(2);
  expect(engine.st.playing).toBe(true);
  // the last track, taken: no playlist end is announced
  take = true;
  await act(async () => { engine.endTrack(); });
  await settle();
  expect(ends).toEqual([0, 1, 2]);
  expect(onPlaylistEnd).not.toHaveBeenCalled();
});

test('onTrackEnd: a clip\'s end goes to the host once and holds the engine there', async () => {
  const engine = new FakeEngine();
  const ends: number[] = [];
  mount(engine, { onTrackEnd: (c) => { ends.push(c.index); return true; } });
  await settle();
  const clipped: Playlist = { ...three, tracks: [track('a', 0, { clip: { startSeconds: 10, endSeconds: 40 } }), track('b', 1), track('c', 2)] };
  await act(async () => { await api!.load(clipped, { trackIndex: 0, positionSeconds: 0 }); });
  await act(async () => { api!.play(); });
  await at(engine, 40);
  await settle();
  expect(ends).toEqual([0]);
  expect(engine.st.playing).toBe(false);
  expect(engine.st.index).toBe(0);
  // the file running out afterwards is the same end
  await act(async () => { engine.endTrack(); });
  expect(ends).toEqual([0]);
});
