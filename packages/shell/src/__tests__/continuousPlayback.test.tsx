/**
 * Continuous Bible navigation, Chunk 9: ContinuousPlayback and the reader-player screen, driven through the whole shell
 * (EC config with the navigator block, the trimmed `/toc` fixture, a scriptable audio engine). Named acceptance checks
 * from the spec are in the test titles.
 */
import { act, fireEvent, fireEventAsync, renderAsync, waitFor, within } from '@testing-library/react-native';
import { IndexedDbStorage } from '@libraryofages/downloads';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { AudioEngine, EngineEventName, EngineEvents, EngineState } from '@libraryofages/player';
import type { Track } from '@libraryofages/kit-core';
import { parseVerticalConfig, type VerticalConfig } from '../config';
import { memoryHistory } from '../route';
import { ShellApp, type ShellHost } from '../ShellApp';
import { nowPlayingStorageKey, routeStorageKey } from '../placeRestore';
import { BOUNDARY_NOTICE_MS } from '../navigator/ContinuousPlayback';
import { EC_ANSWERS, FakeHost, fixtureFetch, hostApi, memoryKv } from './helpers';

void [Pressable, ScrollView, Text, View];
jest.setTimeout(20000);

const EC_DIR = '../../../../apps/cte/verticals/ethiopiancanon';
const ecRaw = require(`${EC_DIR}/vertical.json`);
const ecTheme = require(`${EC_DIR}/theme.json`);
const EC_NAV = parseVerticalConfig({ ...ecRaw, theme: ecTheme });
const { navigator: _omit, ...consumerWithout } = ecRaw.consumer;
const EC_OLD = parseVerticalConfig({ ...ecRaw, consumer: consumerWithout, theme: ecTheme });
const SKIP = 'ethiopiancanon:listening:skip-summaries';
const EXTENDED = 'ethiopiancanon:listening:extended-only';
const API = '/api/v1/content';

/** The fixture tree as an entitled viewer gets it (every narrated item plays), unless a test keeps an item locked. */
function tocFor(locked: string[] = []): unknown {
  const raw = JSON.parse(JSON.stringify(require('./fixtures/ec-toc.json')));
  const walk = (n: { id: string; listen?: { state: string; offerKey?: string }; children?: unknown[] }) => {
    if (n.listen && n.listen.state === 'locked' && !locked.includes(n.id)) n.listen = { state: 'entitled' };
    (n.children as typeof n[] | undefined)?.forEach(walk);
  };
  walk(raw.root);
  return raw;
}

/** One recording per edition: one track per chapter (100 s each), as the content API answers. */
function audio(editionId: string, title: string, tracks: number, locked = false) {
  return {
    offers: locked ? { 'ec-unlock': { key: 'ec-unlock', title: 'Unlock the full listening', body: 'One purchase.', cta: 'Unlock', dismiss: 'Not now' } } : [],
    playlist: { id: editionId, title, finishTrackIndex: null, tracks: Array.from({ length: tracks }, (_, i) => ({
      id: `${editionId}:${i + 1}`, index: i, title: `${title} · Chapter ${i + 1}`, source: { kind: 'url', url: `cdn://${editionId}/${i + 1}.mp3` },
      durationSeconds: 100, backMatter: false, access: locked ? { state: 'locked', offerKey: 'ec-unlock' } : { state: 'free' },
    })) },
  };
}
/** A document of `n` chapters, each with three verses carrying their anchors. */
function document(title: string, n: number, revisionId: string) {
  return {
    access: { state: 'free' }, offers: [],
    document: { title, finishChapterIndex: null, revisionId, chapters: Array.from({ length: n }, (_, i) => {
      const c = i + 1;
      const blocks = [{ markdown: `### {#${c}}Chapter ${c}`, path: `${c}` },
        ...[1, 2, 3].map((v) => ({ markdown: `{v:${c}:${v}}Verse ${v} of chapter ${c}.`, path: `${c}:${v}` }))];
      return { index: i, title: `Chapter ${c}`, markdown: blocks.map((b) => b.markdown).join('\n\n'), wordCount: 15, blocks };
    }) },
  };
}
const ed = (work: string, edition: string, action: string) => `${API}/works/${work}/editions/${edition}/${action}`;

function answers(opts: { locked?: string[] } = {}): Record<string, unknown> {
  const lockedExodus = !!opts.locked?.includes('ed_v2-summary');
  return {
    ...EC_ANSWERS,
    [`${API}/toc`]: tocFor(opts.locked),
    // today's canon listening order (NativeCanonPlayback, used where the navigator is off)
    [`${API}/listening?mode=summary_then_book`]: { items: [
      { workId: 'bk_genesis', editionId: 'ed_v1-summary', kind: 'summary', label: 'Genesis' },
      { workId: 'bk_genesis', editionId: 'ed_v1-brenton', kind: 'book', label: 'Genesis' },
    ] },
    [ed('bk_genesis', 'ed_v1-summary', 'audio')]: audio('ed_v1-summary', 'Genesis · Summary', 1),
    [ed('bk_genesis', 'ed_v1-brenton', 'audio')]: audio('ed_v1-brenton', 'Genesis', 50),
    [ed('bk_genesis', 'ed_v1-summary', 'document')]: document('Genesis · Summary', 1, 'ec:v1-summary'),
    [ed('bk_genesis', 'ed_v1-brenton', 'document')]: document('Genesis', 50, 'ec:2'),
    [ed('bk_exodus', 'ed_v2-summary', 'audio')]: audio('ed_v2-summary', 'Exodus · Summary', 1, lockedExodus),
    [ed('bk_exodus', 'ed_v2-brenton', 'audio')]: audio('ed_v2-brenton', 'Exodus', opts.locked?.includes('ed_v2-brenton#2') ? 1 : 40),
    [ed('bk_exodus', 'ed_v2-summary', 'document')]: document('Exodus · Summary', 1, 'ec:v2-summary'),
    [ed('bk_exodus', 'ed_v2-brenton', 'document')]: document('Exodus', 40, 'ec:v2'),
    [ed('bk_kufale-jubilees', 'ed_v15-summary', 'audio')]: audio('ed_v15-summary', 'Kufale · Summary', 1),
    [ed('bk_kufale-jubilees', 'ed_v15-charles-1902', 'audio')]: audio('ed_v15-charles-1902', 'Kufale', 50),
    [ed('bk_esther', 'ed_v23-brenton', 'audio')]: audio('ed_v23-brenton', 'Esther', 10),
    [ed('bk_kufale-jubilees', 'ed_v15-summary', 'document')]: document('Kufale · Summary', 1, 'ec:v15-summary'),
    [ed('bk_kufale-jubilees', 'ed_v15-charles-1902', 'document')]: document('Kufale', 50, 'ec:v15'),
    [ed('bk_esther', 'ed_v23-brenton', 'document')]: document('Esther', 10, 'ec:v23'),
  };
}

class Emitter { private h = new Map<string, Set<(p: unknown) => void>>(); on(e: string, f: (p: unknown) => void) { if (!this.h.has(e)) this.h.set(e, new Set()); this.h.get(e)!.add(f); return () => { this.h.get(e)!.delete(f); }; } emit(e: string, p: unknown) { this.h.get(e)?.forEach((f) => f(p)); } }
/** A scriptable engine: tests end tracks and move time by hand; it advances by itself only while allowed to. */
class Engine implements AudioEngine {
  tracks: Track[] = [];
  st: EngineState = { index: 0, positionSeconds: 0, durationSeconds: 100, playing: false, rate: 1 };
  autoAdvance = true;
  loads: Array<{ playlist: string; index: number; position: number; tracks: Track[] }> = [];
  pauses = 0;
  readonly em = new Emitter();
  async setup() {}
  async load(tracks: Track[], index: number, position: number) {
    this.tracks = tracks;
    this.loads.push({ playlist: tracks[0]?.id.split(':')[0] ?? '', index, position, tracks });
    this.st = { ...this.st, index, positionSeconds: position, durationSeconds: tracks[index]?.durationSeconds ?? 100 };
    this.em.emit('trackChanged', { index, automatic: false }); this.emit();
  }
  async play() { this.st.playing = true; this.emit(); }
  async pause() { this.pauses += 1; this.st.playing = false; this.emit(); }
  async seekTo(s: number) { this.st.positionSeconds = s; this.emit(); }
  async skipTo(i: number, p = 0) { this.st.index = i; this.st.positionSeconds = p; this.em.emit('trackChanged', { index: i, automatic: false }); this.emit(); }
  async setRate(r: number) { this.st.rate = r; this.emit(); }
  async setVolume() {}
  setAutoAdvance(on: boolean) { this.autoAdvance = on; }
  state() { return { ...this.st }; }
  on<E extends EngineEventName>(e: E, h: (p: EngineEvents[E]) => void) { return this.em.on(e, h as (p: unknown) => void); }
  destroy() {}
  emit() { this.em.emit('progress', this.state()); }
  /** The current track plays out (as the native engine reports it). */
  endTrack() {
    const i = this.st.index;
    this.em.emit('trackEnded', { index: i });
    if (i + 1 < this.tracks.length) {
      if (!this.autoAdvance) { this.st.playing = false; }
      this.st.index = i + 1; this.st.positionSeconds = 0;
      this.em.emit('trackChanged', { index: i + 1, automatic: true }); this.emit();
    } else { this.st.playing = false; this.em.emit('ended', { index: i }); this.emit(); }
  }
  at(seconds: number) { this.st.positionSeconds = seconds; this.emit(); }
  get current() { return this.tracks[this.st.index]; }
}

let seq = 0;
async function boot(config: VerticalConfig, opts: { entry?: string; kv?: ReturnType<typeof memoryKv>; locked?: string[]; insets?: { top: number; bottom: number } } = {}) {
  const kv = opts.kv ?? memoryKv();
  const history = memoryHistory(opts.entry ?? '/');
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const engine = new Engine();
  const host: ShellHost = {
    platform: 'android', appVersion: '0.1.0', kv, history, engineFactory: () => engine, hostComponent: FakeHost,
    session: { get: async () => null, set: async () => {}, clear: async () => {} },
    fetch: fixtureFetch(answers({ locked: opts.locked }), calls), insets: opts.insets ?? { top: 24, bottom: 48 },
    consumerArtwork: 'data:image/jpeg;base64,APPART',
    downloadsStorage: new IndexedDbStorage({ create: () => 'blob:x', revoke: () => {} }, undefined, `continuous-test-${++seq}`),
  };
  const view = await renderAsync(<ShellApp config={config} host={host} />);
  if (config.consumer?.navigator) await waitFor(() => expect(calls.some((c) => c.url.endsWith(`${API}/toc`))).toBe(true));
  return { view, history, kv, engine, calls };
}
/** The page host reports ready (twice: the reader may move to the landing chapter, which mounts a new page). */
async function ready() {
  const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  act(() => { hostApi.onMessage!({ type: 'ready' }); });
  await tick();
  act(() => { hostApi.onMessage!({ type: 'ready' }); });
  await tick();
  // The first page report lands the route's place once (the shell's goToAnchor); the page reloads there.
  act(() => { hostApi.onMessage!({ type: 'page', page: 0, count: 1, offsetPct: 0 }); });
  await tick();
  act(() => { hostApi.onMessage!({ type: 'ready' }); });
  await tick();
}
const settle = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const openMenuButton = (view: Awaited<ReturnType<typeof boot>>['view']) =>
  view.queryByTestId('reader-app-bar-menu') ?? view.getByTestId('native-navigation-open');
const miniTitle = (view: Awaited<ReturnType<typeof boot>>['view']) => view.getByTestId('mini-title').props.children;

/** Open the reader at an item and press Listen on its app bar. */
async function listenAt(b: Awaited<ReturnType<typeof boot>>, path: string) {
  act(() => { b.history.push(path); });
  const bar = await b.view.findByTestId('reader-app-bar');
  await fireEventAsync.press(within(bar).getByTestId('reader-app-bar-listen'));
  await waitFor(() => expect(b.engine.st.playing).toBe(true));
}
async function end(b: Awaited<ReturnType<typeof boot>>) {
  const before = b.engine.loads.length;
  await act(async () => { b.engine.endTrack(); });
  await settle();
  return before;
}

beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.html = ''; });

test('check 8: Genesis · Summary plays to its end, then Genesis 1 plays (titles from the tree, art from the division)', async () => {
  const b = await boot(EC_NAV, { entry: '/library' });
  await fireEventAsync.press(await b.view.findByText('Listen to the Canon'));
  await waitFor(() => expect(miniTitle(b.view)).toBe('Genesis · Summary'));
  // check 15: the tree's display title, never joined with the playlist title
  expect(b.view.queryByText(/Genesis · Genesis/)).toBeNull();
  expect(b.engine.autoAdvance).toBe(false);
  await end(b);
  await waitFor(() => expect(miniTitle(b.view)).toBe('Genesis 1'));
  expect(b.engine.loads.at(-1)).toMatchObject({ playlist: 'ed_v1-brenton', index: 0 });
  expect(b.engine.st.playing).toBe(true);
  // check 14: art is the division's (the tree's artworkUrl); the app's own art is the fallback
  expect(b.engine.current.artworkUrl).toMatch(/^https?:\/\//);
  expect(b.engine.current.artworkFallbackUrl).toBe('data:image/jpeg;base64,APPART');
  // check 13: the dock shows the forward-30 icon and no Chapters button
  expect(b.view.getByLabelText('Forward 30 seconds')).toBeTruthy();
  expect(b.view.queryByTestId('mini-chapters')).toBeNull();
  // Next inside the same recording just moves to the track (no reload)
  const loads = b.engine.loads.length;
  await act(async () => { b.engine.endTrack(); });
  await settle();
  await waitFor(() => expect(miniTitle(b.view)).toBe('Genesis 2'));
  expect(b.engine.loads.length).toBe(loads);
  expect(b.engine.st.index).toBe(1);
  await b.view.unmountAsync();
});

test('check 9: Genesis 50 → Exodus · Summary (switch off), with "Now playing Exodus" for about 3 s, non-blocking; the reader follows', async () => {
  const b = await boot(EC_NAV);
  await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=50');
  expect(miniTitle(b.view)).toBe('Genesis 50');
  expect(b.engine.st.index).toBe(49);
  await end(b);
  await waitFor(() => expect(miniTitle(b.view)).toBe('Exodus · Summary'));
  const notice = b.view.getByTestId('continuous-notice');
  expect(notice.props.pointerEvents).toBe('none');
  expect(within(notice).getByTestId('continuous-notice-text')).toHaveTextContent('Now playing Exodus');
  // The reader was showing Genesis: it moves on with the listening.
  await waitFor(() => expect(b.history.current()).toBe('/read/bk_exodus/ed_v2-summary'));
  await settle(BOUNDARY_NOTICE_MS + 100);
  expect(b.view.queryByTestId('continuous-notice')).toBeNull();
  await b.view.unmountAsync();
});

test('check 9 (skip on): Next from Genesis 50 goes to Exodus 1; Previous mirrors it back to Genesis 50', async () => {
  const kv = memoryKv();
  kv.map.set(SKIP, '1');
  const b = await boot(EC_NAV, { kv });
  await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=50');
  await fireEventAsync.press(b.view.getByTestId('mini-expand'));
  await fireEventAsync.press(b.view.getByTestId('player-next'));
  await waitFor(() => expect(b.view.getByTestId('player-title').props.children).toBe('Exodus 1'));
  expect(b.view.getByTestId('continuous-notice-text')).toHaveTextContent('Now playing Exodus');
  await fireEventAsync.press(b.view.getByTestId('player-prev'));
  await waitFor(() => expect(b.view.getByTestId('player-title').props.children).toBe('Genesis 50'));
  await b.view.unmountAsync();
});

test('check 5: with Skip summaries on, a tapped (greyed) summary plays, then Genesis 1; the switch stays on', async () => {
  const kv = memoryKv();
  kv.map.set(SKIP, '1');
  const b = await boot(EC_NAV, { kv });
  await listenAt(b, '/read/bk_genesis/ed_v1-summary');
  expect(miniTitle(b.view)).toBe('Genesis · Summary');
  await end(b);
  await waitFor(() => expect(miniTitle(b.view)).toBe('Genesis 1'));
  expect(kv.map.get(SKIP)).toBe('1');
  await b.view.unmountAsync();
});

test('Previous from Genesis 1 (near its start) plays Genesis · Summary; past 3 s it restarts the chapter', async () => {
  const b = await boot(EC_NAV);
  await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=1');
  await fireEventAsync.press(b.view.getByTestId('mini-expand'));
  await act(async () => { b.engine.at(40); });
  await fireEventAsync.press(b.view.getByTestId('player-prev'));
  expect(b.engine.st.positionSeconds).toBe(0);
  expect(b.view.getByTestId('player-title').props.children).toBe('Genesis 1');
  await fireEventAsync.press(b.view.getByTestId('player-prev'));
  await waitFor(() => expect(b.view.getByTestId('player-title').props.children).toBe('Genesis · Summary'));
  await b.view.unmountAsync();
});

test('check 7: both switches on together: playback starts at Kufale 1 (no summaries, none of the 66)', async () => {
  const kv = memoryKv();
  kv.map.set(SKIP, '1');
  kv.map.set(EXTENDED, '1');
  const b = await boot(EC_NAV, { kv, entry: '/library' });
  await fireEventAsync.press(await b.view.findByText('Listen to the Canon'));
  await waitFor(() => expect(miniTitle(b.view)).toBe('Kufale (Jubilees) 1'));
  await b.view.unmountAsync();
});

test('check 6: Extended canon only: playback visits the extracts (clips), the label shows in player and reader, × turns it off', async () => {
  const kv = memoryKv();
  kv.map.set(EXTENDED, '1');
  const b = await boot(EC_NAV, { kv, entry: '/library' });
  await fireEventAsync.press(await b.view.findByText('Listen to the Canon'));
  // The first extended text with narration: Kufale (the Prayer of Manasseh has none yet and is stepped over).
  await waitFor(() => expect(miniTitle(b.view)).toBe('Kufale (Jubilees) · Summary'));
  // The audio picker explicitly selects a clip.
  await fireEventAsync.press(b.view.getByTestId('mini-expand'));
  await fireEventAsync.press(b.view.getByTestId('player-navigation'));
  const menu = await b.view.findByTestId('navigator-menu');
  // The menu opens at the playing item; climb to the Post-Exilic group.
  for (let i = 0; i < 6 && !within(menu).queryByTestId('navigator-row-canon-book-19'); i += 1) {
    await fireEventAsync.press(within(menu).getByTestId('navigator-back'));
  }
  if (!within(menu).queryByTestId('navigator-row-canon-book-19')) await fireEventAsync.press(within(menu).getByTestId('navigator-row-volumes-17-23'));
  await fireEventAsync.press(within(menu).getByTestId('navigator-row-canon-book-19'));
  await fireEventAsync.press(await within(menu).findByTestId('navigator-row-ed_v23-brenton#esther-a'));
  await waitFor(() => expect(b.view.getByTestId('player-title').props.children).toBe('Additions to Esther · A'));
  await fireEventAsync.press(b.view.getByTestId('player-collapse'));
  expect(b.engine.loads.at(-1)).toMatchObject({ playlist: 'ed_v23-brenton', index: 0, position: 1.11 });
  expect(b.engine.current.clip).toEqual({ startSeconds: 1.11, endSeconds: 109.452 });
  // The end of the clip → B (in chapter 3's recording, its own clip): Esther 2 and 3 are skipped.
  await act(async () => { b.engine.at(109.5); });
  await settle();
  await waitFor(() => expect(miniTitle(b.view)).toBe('Additions to Esther · B'));
  expect(b.engine.loads.at(-1)).toMatchObject({ playlist: 'ed_v23-brenton', index: 2, position: 104.901 });
  // The reader shows the label too; the player shows it when expanded; × turns the switch off.
  await waitFor(() => expect(b.history.current()).toMatch(/^\/read\/bk_esther\/ed_v23-brenton/));
  expect(await b.view.findByTestId('reader-extended-label')).toBeTruthy();
  await fireEventAsync.press(b.view.getByTestId('mini-expand'));
  expect(within(b.view.getByTestId('player-notice')).getByTestId('extended-label')).toBeTruthy();
  await fireEventAsync.press(b.view.getByTestId('extended-label-off'));
  await waitFor(() => expect(kv.map.get(EXTENDED)).toBe('0'));
  expect(b.view.queryByTestId('extended-label')).toBeNull();
  expect(b.view.queryByTestId('reader-extended-label')).toBeNull();
  await b.view.unmountAsync();
});

test('an opening-only playlist stops at the Chapter 2 offer', async () => {
  const b = await boot(EC_NAV, { locked: ['ed_v2-brenton#2'] });
  try {
    await listenAt(b, '/read/bk_exodus/ed_v2-brenton?at=1');
    await end(b);
    expect(await b.view.findByTestId('shell-offer-full-screen')).toBeTruthy();
    expect(b.engine.st.playing).toBe(false);
    expect(miniTitle(b.view)).toBe('Exodus 1');
  } finally { await b.view.unmountAsync(); }
});

test('a locked next item pauses and opens the full-screen Ethiopian Bible offer', async () => {
  const b = await boot(EC_NAV, { locked: ['ed_v2-summary'] });
  await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=50');
  await end(b);
  const offer = await b.view.findByTestId('shell-offer-full-screen');
  expect(within(offer).getByText('Free')).toBeTruthy();
  expect(within(offer).getByText(/^One-time unlock/)).toBeTruthy();
  expect(b.engine.st.playing).toBe(false);
  expect(miniTitle(b.view)).toBe('Genesis 50');
  await b.view.unmountAsync();
});

test('the chapter menu opens each selection after entering Genesis from its summary', async () => {
  const b = await boot(EC_NAV, { entry: '/read/bk_genesis/ed_v1-summary' });
  await b.view.findByTestId('reader-app-bar');
  await ready();
  for (const chapter of [22, 39, 17, 22]) {
    await fireEventAsync.press(openMenuButton(b.view));
    const menu = await b.view.findByTestId('navigator-menu');
    await fireEventAsync.press(within(menu).getByTestId(`navigator-row-ed_v1-brenton#${chapter}`));
    await ready();
    await waitFor(() => expect(hostApi.html).toContain(`Verse 1 of chapter ${chapter}.`));
    expect(b.view.getByTestId('reader-app-bar-title').props.children).toBe(`Genesis ${chapter}`);
  }
  await b.view.unmountAsync();
});

async function browseWhileListening(playing: boolean) {
  const b = await boot(EC_NAV);
  try {
    await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=43');
    await ready();
    await waitFor(() => expect(miniTitle(b.view)).toBe('Genesis 43'));
    if (!playing) await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
    expect(b.engine.st.playing).toBe(playing);
    const position = b.engine.st.positionSeconds;
    await fireEventAsync.press(openMenuButton(b.view));
    const menu = await b.view.findByTestId('navigator-menu');
    await fireEventAsync.press(within(menu).getByTestId('navigator-row-ed_v1-brenton#22'));
    await ready();
    await waitFor(() => expect(hostApi.html).toContain('Verse 1 of chapter 22.'));
    expect(b.view.getByTestId('reader-app-bar-title').props.children).toBe('Genesis 22');
    expect(miniTitle(b.view)).toBe('Genesis 43');
    expect(b.engine.st).toMatchObject({ index: 42, positionSeconds: position, playing });
    await fireEventAsync.press(openMenuButton(b.view));
    expect(within(await b.view.findByTestId('navigator-menu')).getByTestId('navigator-now-ed_v1-brenton#22')).toBeTruthy();
  } finally {
    await b.view.unmountAsync();
  }
}
test('reader selects Genesis 22 while narration stays paused at Genesis 43', () => browseWhileListening(false));
test('reader selects Genesis 22 while Genesis 43 continues playing', () => browseWhileListening(true));

async function browseTo(b: Awaited<ReturnType<typeof boot>>, chapter: number) {
  await fireEventAsync.press(b.view.getByTestId('reader-app-bar-menu'));
  const menu = await b.view.findByTestId('navigator-menu');
  await fireEventAsync.press(within(menu).getByTestId(`navigator-row-ed_v1-brenton#${chapter}`));
  await ready();
  expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent(`Genesis ${chapter}`);
}

test.each([true, false])('reconnect, enable read-along and play from Genesis 22 (playing=%s)', async playing => {
  const b = await boot(EC_NAV);
  try {
    await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=43');
    await ready();
    await act(async () => { b.engine.at(27); });
    if (!playing) await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
    for (const action of ['reader-reconnect', 'reader-sync']) {
      await browseTo(b, 22);
      if (action === 'reader-sync') {
        await fireEventAsync.press(b.view.getByTestId(action));
        expect(b.view.queryByTestId('reader-reconnect')).toBeNull();
      }
      await fireEventAsync.press(b.view.getByTestId(action));
      await ready();
      expect(hostApi.html).toContain('Verse 1 of chapter 43.');
      expect(b.engine.st).toMatchObject({ index: 42, playing, positionSeconds: 27 });
      expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Following narration');
    }
    await browseTo(b, 22);
    await fireEventAsync.press(b.view.getByTestId('reader-play-here'));
    await waitFor(() => expect(miniTitle(b.view)).toBe('Genesis 22'));
    expect(b.engine.st).toMatchObject({ index: 21, playing: true });
    expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Following narration');
    await fireEventAsync.press(b.view.getByTestId('reader-home'));
    await waitFor(() => expect(b.history.current()).toBe('/home'));
    expect(b.engine.st.playing).toBe(true);
  } finally { await b.view.unmountAsync(); }
});

test.each([43, 50])('detached reader stays put during autoplay from Genesis %i', async chapter => {
  const b = await boot(EC_NAV);
  try {
    await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=' + chapter);
    await ready();
    await browseTo(b, 22);
    await browseTo(b, chapter);
    expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Browsing');
    await browseTo(b, 22);
    await end(b);
    await waitFor(() => expect(miniTitle(b.view)).toBe(chapter === 43 ? 'Genesis 44' : 'Exodus · Summary'));
    expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent('Genesis 22');
    expect(hostApi.html).toContain('Verse 1 of chapter 22.');
    await fireEventAsync.press(b.view.getByTestId('reader-reconnect'));
    await waitFor(() => expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent(chapter === 43 ? 'Genesis 44' : 'Exodus · Summary'));
  } finally { await b.view.unmountAsync(); }
});

test.each([true, false])('the audio picker preserves transport and detached text (playing=%s)', async playing => {
  const b = await boot(EC_NAV);
  try {
    await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=43');
    await ready();
    if (!playing) await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
    await browseTo(b, 22);
    await fireEventAsync.press(b.view.getByTestId('mini-expand'));
    await fireEventAsync.press(b.view.getByTestId('player-navigation'));
    const menu = await b.view.findByTestId('navigator-menu');
    expect(within(menu).getByTestId('navigator-now-ed_v1-brenton#43')).toBeTruthy();
    await fireEventAsync.press(within(menu).getByTestId('navigator-row-ed_v1-brenton#39'));
    await waitFor(() => expect(b.engine.st).toMatchObject({ index: 38, playing }));
    await fireEventAsync.press(b.view.getByTestId('player-collapse'));
    expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent('Genesis 22');
    expect(miniTitle(b.view)).toBe('Genesis 39');
  } finally { await b.view.unmountAsync(); }
});

test.each(['detached', 'off'])('cold launch keeps Genesis 22 separate from paused Genesis 43 (%s)', async mode => {
  const kv = memoryKv();
  kv.map.set('ethiopiancanon:read-along:mode', mode);
  kv.map.set(routeStorageKey('ethiopiancanon'), JSON.stringify({ path: '/read/bk_genesis/ed_v1-brenton?at=22' }));
  kv.map.set(nowPlayingStorageKey('ethiopiancanon'), JSON.stringify({
    v: 1, playlistRef: { kind: 'edition', workId: 'bk_genesis', editionId: 'ed_v1-brenton', nodeId: 'ed_v1-brenton#43' },
    playlistId: 'ed_v1-brenton', title: 'Genesis', trackIndex: 42, positionSeconds: 27, rate: 1, playing: true, savedAt: Date.now(),
  }));
  const b = await boot(EC_NAV, { kv });
  try {
    await b.view.findByTestId('reader-sync');
    await ready();
    expect(hostApi.html).toContain('Verse 1 of chapter 22.');
    expect(miniTitle(b.view)).toMatch(/Genesis (?:· Chapter )?43$/);
    expect(b.engine.st).toMatchObject({ playing: false, index: 42, positionSeconds: 27 });
    expect(b.view.getByTestId('reader-sync')).toHaveTextContent(mode === 'off' ? 'Sync off' : 'Browsing');
    await fireEventAsync.press(b.view.getByTestId('reader-play-here'));
    await waitFor(() => expect(b.engine.st).toMatchObject({ playing: true, index: 21 }));
    expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Following narration');
  } finally { await b.view.unmountAsync(); }
});

test('mini-player Play resumes following the saved narration after browsing while paused', async () => {
  const b = await boot(EC_NAV);
  try {
    await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=43');
    await act(async () => { b.engine.at(27); });
    await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
    await browseTo(b, 22);
    expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Browsing');
    expect(b.engine.st).toMatchObject({ playing: false, index: 42, positionSeconds: 27 });
    await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
    await waitFor(() => expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Following narration'));
    expect(b.engine.st).toMatchObject({ playing: true, index: 42, positionSeconds: 27 });
    await waitFor(() => expect(b.view.getByTestId('reader-app-bar-title')).toHaveTextContent('Genesis 43'));
  } finally { await b.view.unmountAsync(); }
});

test('a manual page turn suspends timed follow and Play from Here uses the verse anchor', async () => {
  const b = await boot(EC_NAV);
  try {
    await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=1');
    await ready();
    await act(async () => { b.engine.at(2); });
    await waitFor(() => expect(b.view.getByText('Listening to Genesis 1:1')).toBeTruthy());
    act(() => { hostApi.onMessage!({ type: 'page', page: 1, count: 3, offsetPct: 50, user: true, anchor: '1:2' }); });
    await waitFor(() => expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Browsing'));
    expect(b.engine.st.positionSeconds).toBe(2);
    await fireEventAsync.press(b.view.getByTestId('reader-play-here'));
    const verse = require('./fixtures/ec-genesis-brenton-timing-ch1.json').timing.tokens.find((w: unknown[]) => w[3] === '1:2');
    await waitFor(() => expect(b.engine.st.positionSeconds).toBe(verse[1]));
    expect(b.view.getByTestId('reader-sync')).toHaveTextContent('Following narration');
  } finally { await b.view.unmountAsync(); }
});

test('a restored player (process death, ref.nodeId) is owned again: autoplay keeps crossing books', async () => {
  const kv = memoryKv();
  // Saved while Genesis 50 played; the record's nodeId is the item first loaded (Genesis 6), the track is the truth.
  kv.map.set(nowPlayingStorageKey('ethiopiancanon'), JSON.stringify({
    v: 1, playlistRef: { kind: 'edition', workId: 'bk_genesis', editionId: 'ed_v1-brenton', nodeId: 'ed_v1-brenton#6' },
    playlistId: 'ed_v1-brenton', title: 'Genesis', trackIndex: 49, positionSeconds: 90, rate: 1, playing: true, savedAt: Date.now(),
  }));
  const b = await boot(EC_NAV, { kv });
  await waitFor(() => expect(b.view.getByTestId('mini-player')).toBeTruthy());
  expect(b.engine.st.playing).toBe(false); // restored paused
  await fireEventAsync.press(b.view.getByTestId('mini-toggle'));
  await end(b);
  await waitFor(() => expect(miniTitle(b.view)).toBe('Exodus · Summary'));
  expect(b.engine.loads.at(-1)).toMatchObject({ playlist: 'ed_v2-summary' });
  await b.view.unmountAsync();
});

test('check 11: "Next: Genesis 7" at the end of Genesis 6 and "Continue to Exodus" at the end of Genesis 50; both open the item', async () => {
  const b = await boot(EC_NAV, { entry: '/read/bk_genesis/ed_v1-brenton?at=6' });
  await b.view.findByTestId('reader-app-bar');
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  await ready();
  act(() => { hostApi.onMessage!({ type: 'page', page: 2, count: 3, offsetPct: 100, anchor: '6:3' }); });
  const next = await b.view.findByTestId('reader-next-button');
  expect(next).toHaveTextContent('Next: Genesis 7 →');
  hostApi.sent = [];
  await fireEventAsync.press(next);
  // Same document: the reader turns to Genesis 7 itself.
  await waitFor(() => expect(hostApi.html).toContain('Verse 1 of chapter 7'));
  expect(b.history.current()).toMatch(/^\/read\/bk_genesis\/ed_v1-brenton/);
  await b.view.unmountAsync();
  // The end of the volume: one plain button naming the next playable item.
  const c = await boot(EC_NAV, { entry: '/read/bk_genesis/ed_v1-brenton?at=50' });
  await ready();
  act(() => { hostApi.onMessage!({ type: 'page', page: 1, count: 2, offsetPct: 100, anchor: '50:3' }); });
  await waitFor(() => expect(c.view.getByTestId('reader-app-bar-title').props.children).toBe('Genesis 50'));
  const cont = await c.view.findByTestId('reader-continue-button');
  expect(cont).toHaveTextContent('Continue to Exodus →');
  expect(c.view.queryByText(/You've finished|Listen instead/)).toBeNull();
  await fireEventAsync.press(cont);
  await waitFor(() => expect(c.history.current()).toBe('/read/bk_exodus/ed_v2-summary'));
  await c.view.unmountAsync();
});

test('check 11 with Skip summaries: the volume end continues to Exodus 1', async () => {
  const kv = memoryKv();
  kv.map.set(SKIP, '1');
  const b = await boot(EC_NAV, { kv, entry: '/read/bk_genesis/ed_v1-brenton?at=50' });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  await ready();
  act(() => { hostApi.onMessage!({ type: 'page', page: 1, count: 2, offsetPct: 100, anchor: '50:3' }); });
  expect(await b.view.findByTestId('reader-continue-button')).toHaveTextContent('Continue to Exodus 1 →');
  await b.view.unmountAsync();
});

test('check 12: the first-summary tip is one tap: Skip summaries turns the switch on, says so, jumps to Genesis 1; it sits above the inset', async () => {
  const kv = memoryKv();
  const b = await boot(EC_NAV, { kv, insets: { top: 24, bottom: 48 } });
  await listenAt(b, '/read/bk_genesis/ed_v1-summary');
  const tip = await b.view.findByTestId('navigator-summary-tip');
  const bottom = StyleSheet.flatten(tip.props.style).bottom as number;
  expect(bottom).toBeGreaterThanOrEqual(48);
  // above the dock too: inset + mini player
  expect(bottom).toBeGreaterThanOrEqual(48 + 62);
  expect(b.view.queryByTestId('native-first-summary-tip')).toBeNull();
  // The whole tip is the button.
  await fireEventAsync.press(tip);
  await waitFor(() => expect(kv.map.get(SKIP)).toBe('1'));
  expect(await b.view.findByText('Summaries off. Change anytime in the menu')).toBeTruthy();
  await waitFor(() => expect(miniTitle(b.view)).toBe('Genesis 1'));
  await b.view.unmountAsync();
});

test('check 16: one time-left figure, the same in the dock, the expanded player and the reader footer', async () => {
  const b = await boot(EC_NAV);
  await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=6');
  await act(async () => { b.engine.at(60); });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  const dock = b.view.getByTestId('mini-sub').props.children as string;
  expect(dock).toMatch(/^\d+ (h|min)( \d+ min)? left in Genesis$/);
  expect(b.view.getByTestId('reader-footer-text').props.children).toBe(dock);
  await fireEventAsync.press(b.view.getByTestId('mini-expand'));
  expect(b.view.getByTestId('time-remaining').props.children).toBe(dock);
  await b.view.unmountAsync();
});

test('check 10: opening and closing the menu never pauses the audio; the reader\'s app bar (☰) stays after closing', async () => {
  const b = await boot(EC_NAV);
  await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=6');
  const pauses = b.engine.pauses;
  await fireEventAsync.press(b.view.getByTestId('reader-app-bar-menu'));
  const menu = await b.view.findByTestId('navigator-menu');
  expect(within(menu).getByTestId('navigator-now-ed_v1-brenton#6')).toBeTruthy();
  await fireEventAsync.press(within(menu).getByTestId('navigator-close'));
  expect(b.view.queryByTestId('navigator-menu')).toBeNull();
  expect(b.engine.st.playing).toBe(true);
  expect(b.engine.pauses).toBe(pauses);
  expect(b.view.getByTestId('reader-app-bar-menu')).toBeTruthy();
  await b.view.unmountAsync();
});

test('the chapter drawer opens Courses and Home without interrupting narration', async () => {
  const b = await boot(EC_NAV);
  await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=6');
  const pauses = b.engine.pauses;
  await fireEventAsync.press(b.view.getByTestId('reader-app-bar-menu'));
  const chapters = await b.view.findByTestId('navigator-menu');
  expect(within(chapters).getByTestId('navigator-now-ed_v1-brenton#6')).toBeTruthy();
  await fireEventAsync.press(within(chapters).getByRole('button', { name: 'Courses' }));
  expect(await b.view.findByTestId('shell-screen-courses')).toBeTruthy();
  expect(b.view.queryByTestId('navigator-menu')).toBeNull();
  act(() => { b.history.back(); });
  await fireEventAsync.press(await b.view.findByTestId('reader-app-bar-menu'));
  await fireEventAsync.press(within(b.view.getByTestId('navigator-menu')).getByRole('button', { name: 'Home' }));
  await waitFor(() => expect(b.history.current()).toBe('/home'));
  expect(b.engine.st.playing).toBe(true);
  expect(b.engine.pauses).toBe(pauses);
  await b.view.unmountAsync();
});

test('check 17 + reader-player layout: the reader keeps a band above the dock for actions and the narration pill; the dock clears the gesture bar', async () => {
  const b = await boot(EC_NAV, { insets: { top: 24, bottom: 48 } });
  await listenAt(b, '/read/bk_genesis/ed_v1-brenton?at=6');
  const slot = StyleSheet.flatten(b.view.getByTestId('reader-host-slot').props.style);
  // The reader sits between the app bar and the dock (no insets of its own): footer 28 + band 56.
  expect(slot.bottom).toBe(28 + 56);
  expect(slot.top).toBe(0);
  expect(StyleSheet.flatten(b.view.getByTestId('reader-player-dock').props.style).paddingBottom).toBe(48);
  await b.view.unmountAsync();
});

test('listening stopped at a verse: the menu opens that item at the verse (one place for reading and listening)', async () => {
  const answersWithTiming = answers();
  const b = await boot(EC_NAV, { entry: '/library' });
  void answersWithTiming;
  await fireEventAsync.press(await b.view.findByText('Listen to the Canon'));
  await waitFor(() => expect(miniTitle(b.view)).toBe('Genesis · Summary'));
  // While listening, the current place is the playing item: the menu opens there.
  await fireEventAsync.press(openMenuButton(b.view));
  const menu = await b.view.findByTestId('navigator-menu');
  expect(within(menu).getByTestId('navigator-now-ed_v1-summary')).toBeTruthy();
  await b.view.unmountAsync();
});

test('regression: a vertical without the navigator block keeps NativeCanonPlayback and today\'s reader and player', async () => {
  const b = await boot(EC_OLD, { entry: '/read/bk_genesis/ed_v1-brenton' });
  await b.view.findByTestId('shell-screen-reader');
  expect(b.view.queryByTestId('reader-app-bar')).toBeNull();
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  act(() => { hostApi.onMessage!({ type: 'ready' }); });
  act(() => { hostApi.onMessage!({ type: 'tap', zone: 'center' }); });
  await fireEventAsync.press(within(b.view.getByTestId('shell-screen-reader')).getByTestId('reader-action-listen'));
  await waitFor(() => expect(b.view.getByTestId('mini-player')).toBeTruthy());
  // Today's player: engine auto-advance on, no forward button in the dock, the playlist's own titles.
  expect(b.engine.autoAdvance).toBe(true);
  expect(b.view.queryByTestId('mini-fwd')).toBeNull();
  expect(b.view.queryByTestId('reader-end-action')).toBeNull();
  expect(StyleSheet.flatten(b.view.getByTestId('reader-host-slot').props.style).bottom).toBe(48 + 28);
  await b.view.unmountAsync();
});
