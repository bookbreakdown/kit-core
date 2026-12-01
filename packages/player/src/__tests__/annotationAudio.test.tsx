import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import type { Annotation, Playlist, ProgressStore, Track } from '@libraryofages/kit-core';
import { Emitter, type AudioEngine, type EngineEventName, type EngineEvents, type EngineState } from '../engine/AudioEngine';
import { PlayerProvider, usePlayer } from '../PlayerProvider';
import { annotationPlaylist, useAnnotationAudio, type AnnotationAudioControl } from '../annotationAudio';
import type { PlayerContextValue } from '../types';

class FakeEngine implements AudioEngine {
  tracks: Track[] = [];
  st: EngineState = { index: 0, positionSeconds: 0, durationSeconds: 10, playing: false, rate: 1 };
  loads: Array<{ ids: string[]; index: number; position: number }> = [];
  readonly em = new Emitter();
  async setup() {}
  async load(tracks: Track[], index: number, position: number) { this.tracks = tracks; this.loads.push({ ids: tracks.map((t) => t.id), index, position }); this.st = { ...this.st, index, positionSeconds: position }; this.emit(); }
  async play() { this.st.playing = true; this.emit(); }
  async pause() { this.st.playing = false; this.emit(); }
  async seekTo(s: number) { this.st.positionSeconds = s; this.emit(); }
  async skipTo(i: number, p = 0) { this.st.index = i; this.st.positionSeconds = p; this.emit(); }
  async setRate(r: number) { this.st.rate = r; this.emit(); }
  async setVolume() {}
  setAutoAdvance() {}
  state() { return { ...this.st }; }
  on<E extends EngineEventName>(e: E, h: (p: EngineEvents[E]) => void) { return this.em.on(e, h); }
  destroy() {}
  emit() { this.em.emit('progress', this.state()); }
}
const store: ProgressStore = { load: async () => null, save: async () => {} };
const theme = { name: 't', colors: { background: 'paper', text: 'ink', muted: 'ash', accent: 'ember', surface: 'card', border: 'line' }, fonts: { serif: 'serif', sans: 'sans' } };
const narration: Playlist = { id: 'ec:v1-brenton:genesis', title: 'Genesis', finishTrackIndex: null,
  tracks: [{ id: 'g1', index: 0, title: 'Chapter 1', source: { kind: 'url', url: 'https://example.test/g1.mp3' }, durationSeconds: 300, backMatter: false }] };
// The real Genesis 1 note "Human beings in God's image" as the content API will carry it (audio URL as served).
const note: Annotation = { id: '2', anchor: { editionRevisionId: 'ec:v1-brenton', path: '1:27' }, words: { start: 4, end: 9 }, category: 'key_concepts',
  title: 'Human beings in God’s image', body: 'The image of God belongs to humanity…',
  audioUrl: 'https://my.cleartexteditions.com/api/ec/audio/cf6a53ef6ff7e5bd4ece86871beb576e/files/note-v1-image_of_god.mp3', access: { state: 'free' } };

let api: PlayerContextValue | null = null;
let notes: AnnotationAudioControl | null = null;
function Grab() { const p = usePlayer(); const n = useAnnotationAudio(); useEffect(() => { api = p; notes = n; }); return <Text>{n.playingId ?? '-'}</Text>; }

test('a note plays through the player in place of the narration, and the narration comes back where it was', async () => {
  const engine = new FakeEngine();
  const ui = render(<PlayerProvider theme={theme} progressStore={store} engineFactory={() => engine}><Grab /></PlayerProvider>);
  await act(async () => { await api!.load(narration, { trackIndex: 0, positionSeconds: 0 }); });
  act(() => { engine.st.positionSeconds = 142; engine.emit(); });
  await act(async () => { notes!.play(note); await Promise.resolve(); await Promise.resolve(); });
  await waitFor(() => expect(engine.st.playing).toBe(true));
  expect(engine.loads.at(-1)).toEqual({ ids: ['note:2'], index: 0, position: 0 });
  expect(engine.tracks[0].source).toEqual({ kind: 'url', url: note.audioUrl });
  expect(ui.getByText('2')).toBeTruthy();
  expect(notes!.playingId).toBe('2');
  let back = false;
  await act(async () => { back = await notes!.returnToNarration(); });
  expect(back).toBe(true);
  expect(engine.loads.at(-1)).toEqual({ ids: ['g1'], index: 0, position: 142 });
  expect(engine.st.playing).toBe(false);
  expect(notes!.playingId).toBeNull();
});

test('a locked note, or one without audio, never reaches the player', () => {
  expect(annotationPlaylist({ ...note, access: { state: 'locked', offerKey: 'ec-unlock' } })).toBeNull();
  expect(annotationPlaylist({ ...note, audioUrl: null })).toBeNull();
  expect(annotationPlaylist({ ...note, access: { state: 'preview' } })?.tracks[0].source).toEqual({ kind: 'url', url: note.audioUrl });
});
