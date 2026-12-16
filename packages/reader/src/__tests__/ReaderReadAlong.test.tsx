import { useEffect } from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { BookDocument, PlaybackClock, PositionStore, Timing } from '@libraryofages/kit-core';
import { paragraphKey } from '@libraryofages/kit-core';
import { Reader } from '../Reader';
import { buildReaderDocument, type HostCommand, type HostMessage } from '../document';
import type { PageHostHandle, PageHostProps } from '../host/types';
import type { ReaderThemes, SettingsStore } from '../types';

const hostApi: { onMessage: ((m: HostMessage) => void) | null; sent: HostCommand[] } = { onMessage: null, sent: [] };
function FakeHost({ onMessage, hostRef }: PageHostProps) {
  hostApi.onMessage = onMessage;
  useEffect(() => {
    const handle: PageHostHandle = { send: (cmd) => { hostApi.sent.push(cmd as HostCommand); } };
    hostRef?.(handle);
    return () => { hostRef?.(null); };
  }, [hostRef]);
  return <Text testID="fake-host">host</Text>;
}
const settings: SettingsStore = { get: async () => null, set: async () => {} };
const positions: PositionStore = { load: async () => null, save: async () => {} };
const theme = (name: string) => ({ name, colors: { background: `bg-${name}`, text: `t-${name}`, muted: `m-${name}`, accent: `a-${name}`, surface: `s-${name}`, border: `b-${name}` }, fonts: { serif: 'serif', sans: 'sans' } });
const themes: ReaderThemes = { light: theme('light'), sepia: theme('sepia'), dark: theme('dark') };

// Genesis-shaped: a heading block, then one block per verse, each verse carrying its anchor path.
const verses = ['In the beginning God made the heaven and the earth.', 'But the earth was unsightly and unfurnished.', 'And God said, Let there be light, and there was light.'];
const doc: BookDocument = { title: 'Genesis', finishChapterIndex: null, chapters: [
  { index: 0, title: 'Chapter 1', markdown: ['### Chapter 1', ...verses].join('\n\n'), wordCount: 30 },
  { index: 1, title: 'Chapter 2', markdown: '### Chapter 2\n\nAnd the heavens and the earth were finished.', wordCount: 10 },
] };
const blockPaths = [['1', '1:1', '1:2', '1:3'], ['2', '2:1']];
// One word per 0.5 s through chapter 1, then chapter 2's first verse.
const tokens: Array<[string, number, number, string, number]> = [];
let at = 0;
verses.forEach((v, vi) => v.split(' ').forEach((w, wi) => { tokens.push([w, at, at + 0.4, `1:${vi + 1}`, wi]); at += 0.5; }));
const ch2Start = at;
'And the heavens'.split(' ').forEach((w, wi) => { tokens.push([w, at, at + 0.4, '2:1', wi]); at += 0.5; });
const timing: Timing = { v: 2, granularity: 'word', revisionId: 'ec:2', audioSha256: null, tokens };

const msg = (m: HostMessage) => act(() => { hostApi.onMessage?.(m); });
const lastFollow = () => [...hostApi.sent].reverse().find((c) => c.cmd === 'follow');
const tick = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

beforeEach(() => { jest.useFakeTimers(); hostApi.onMessage = null; hostApi.sent = []; });
afterEach(() => { jest.useRealTimers(); });

function mount(clock: PlaybackClock | null, extra: Record<string, unknown> = {}) {
  const props = { bookId: 'gen', document: doc, themes, positionStore: positions, settingsStore: settings, hostComponent: FakeHost,
    readAlong: { timing, clock, blockPaths }, ...extra };
  const utils = render(<Reader {...props} />);
  return { ...utils, props };
}
async function ready() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' });
}

test('the reader follows the narration by itself, word by word, and the follow page turn across a page boundary is not the reader\'s', async () => {
  const onUserNavigate = jest.fn();
  const view = mount({ positionSeconds: 0.1, playing: true, rate: 1 }, { onUserNavigate });
  await ready();
  tick(100);
  expect(lastFollow()).toEqual({ cmd: 'follow', block: 1, frac: expect.any(Number), word: 0 });
  // The clock runs on: 2.1 s later the narrator is on word 4 of verse 1 ("made").
  tick(2100);
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 1, word: 4 }));
  // The spoken word passes the page end: the page document turns the page itself and reports it as not the reader's.
  msg({ type: 'page', page: 1, count: 3, offsetPct: 50, user: false });
  expect(onUserNavigate).not.toHaveBeenCalled();
  expect(view.queryByTestId('reader-back-to-narration')).toBeNull();
  tick(3000);
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 2 }));
});

test('a manual page turn suspends following until Back to narration is pressed', async () => {
  const view = mount({ positionSeconds: 0.1, playing: true, rate: 1 }, { furthest: { chapterIndex: 1, offsetPct: 0 } });
  await ready();
  tick(100);
  msg({ type: 'page', page: 2, count: 3, offsetPct: 100, user: true });
  expect(await view.findByTestId('reader-back-to-narration')).toBeTruthy();
  expect(view.queryByTestId('furthest-prompt')).toBeNull();
  const sentBefore = hostApi.sent.length;
  tick(1000);
  // Not following: the clock moves on but nothing is sent except clearing the mark.
  expect(hostApi.sent.slice(sentBefore).every((c) => c.cmd === 'follow' && c.block === null)).toBe(true);
  fireEvent.press(view.getByTestId('reader-back-to-narration'));
  expect(view.queryByTestId('reader-back-to-narration')).toBeNull();
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 1, word: expect.any(Number) }));

  // A pause/play cycle respects the manually chosen reading place.
  msg({ type: 'page', page: 1, count: 3, offsetPct: 50, user: true });
  view.rerender(<Reader {...view.props} readAlong={{ timing, blockPaths, clock: { positionSeconds: 2, playing: false, rate: 1 } }} />);
  view.rerender(<Reader {...view.props} readAlong={{ timing, blockPaths, clock: { positionSeconds: 2, playing: true, rate: 1 } }} />);
  tick(100);
  expect(view.getByTestId('reader-back-to-narration')).toBeTruthy();
  fireEvent.press(view.getByTestId('reader-back-to-narration'));
  expect(view.queryByTestId('reader-back-to-narration')).toBeNull();
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 1 }));
});

test('a manual page turn stays detached when timing arrives later', async () => {
  const clock = { positionSeconds: 0.1, playing: true, rate: 1 };
  const view = mount(clock, { readAlong: { timing: null, clock, blockPaths } });
  await ready();
  msg({ type: 'page', page: 1, count: 3, offsetPct: 50, user: true });
  view.rerender(<Reader {...view.props} readAlong={{ timing, clock, blockPaths }} />);
  tick(100);
  expect(view.getByTestId('reader-back-to-narration')).toBeTruthy();
  expect(hostApi.sent.filter((c) => c.cmd === 'follow').every((c) => c.block === null)).toBe(true);
  fireEvent.press(view.getByTestId('reader-back-to-narration'));
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 1, word: expect.any(Number) }));
});

test('explicit Play resumes following a detached view at the saved listening position', async () => {
  const clock = { positionSeconds: 2, playing: false, rate: 1, playRevision: 1 };
  const view = mount(clock);
  await ready();
  msg({ type: 'page', page: 1, count: 3, offsetPct: 50, user: true });
  expect(await view.findByTestId('reader-back-to-narration')).toBeTruthy();
  view.rerender(<Reader {...view.props} readAlong={{ timing, blockPaths, clock: { ...clock, playing: true, playRevision: 2 } }} />);
  tick(100);
  expect(view.queryByTestId('reader-back-to-narration')).toBeNull();
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 1, word: 4 }));
});

test('silence clears the mark without losing the last word as a Back to narration target', async () => {
  const clock = { positionSeconds: 0.1, playing: false, rate: 1 };
  const view = mount(clock);
  await ready();
  tick(100);
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 1, word: 0 }));

  view.rerender(<Reader {...view.props} readAlong={{ timing, blockPaths, clock: { ...clock, positionSeconds: 0.45 } }} />);
  tick(100);
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 1, word: 0, silent: true }));

  msg({ type: 'page', page: 1, count: 3, offsetPct: 50, user: true });
  fireEvent.press(await view.findByTestId('reader-back-to-narration'));
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 1, word: 0, silent: true }));
  expect(view.queryByTestId('reader-back-to-narration')).toBeNull();

  view.rerender(<Reader {...view.props} readAlong={{ timing, blockPaths, clock: { ...clock, positionSeconds: 0.6 } }} />);
  tick(100);
  expect(lastFollow()).toEqual({ cmd: 'follow', block: 1, frac: expect.any(Number), word: 1 });
});

test('the narration moving into the next chapter takes the reader there', async () => {
  mount({ positionSeconds: ch2Start + 0.1, playing: true, rate: 1 });
  await ready();
  tick(100);
  // The reader changed chapter; the new page host announces itself and receives the follow.
  await ready();
  expect(lastFollow()).toEqual(expect.objectContaining({ block: 1, word: 0 }));
});

test('legacy block timing leaves the reader unmarked and does not follow', async () => {
  const block: Timing = { v: 2, granularity: 'block', revisionId: 'loa:1', audioSha256: null, cues: verses.map((v, i) => [i * 5, i * 5 + 4.5, paragraphKey(v)] as [number, number, string]) };
  render(<Reader bookId="b" document={doc} themes={themes} positionStore={positions} settingsStore={settings} hostComponent={FakeHost} readAlong={{ timing: block, clock: { positionSeconds: 5.5, playing: true, rate: 1 } }} />);
  await ready();
  tick(100);
  expect(hostApi.sent.filter((c) => c.cmd === 'follow' && c.block !== null)).toEqual([]);
});

test('a timing for another edition, a disabled feature or no clock shows nothing', async () => {
  const other: Timing = { ...timing, tokens: tokens.map((t) => [t[0], t[1], t[2], `9:${t[4]}`, t[4]] as [string, number, number, string, number]) };
  const view = render(<Reader bookId="b" document={doc} themes={themes} positionStore={positions} settingsStore={settings} hostComponent={FakeHost} readAlong={{ timing: other, blockPaths, clock: { positionSeconds: 1, playing: true, rate: 1 } }} />);
  await ready();
  tick(500);
  expect(hostApi.sent.filter((c) => c.cmd === 'follow' && c.block !== null)).toEqual([]);
  view.rerender(<Reader bookId="b" document={doc} themes={themes} positionStore={positions} settingsStore={settings} hostComponent={FakeHost} readAlong={{ timing, blockPaths, enabled: false, clock: { positionSeconds: 1, playing: true, rate: 1 } }} />);
  view.rerender(<Reader bookId="b" document={doc} themes={themes} positionStore={positions} settingsStore={settings} hostComponent={FakeHost} readAlong={{ timing, blockPaths, clock: null }} />);
  tick(500);
  expect(hostApi.sent.filter((c) => c.cmd === 'follow' && c.block !== null)).toEqual([]);
  expect(view.queryByTestId('reader-back-to-narration')).toBeNull();
});

test('the page document carries the word follow (regex survives the template literal) and the highlight token', () => {
  const html = buildReaderDocument({ bodyHtml: '<p>x</p>', theme: { ...themes.light, colors: { ...themes.light.colors, highlight: 'hl-x', onHighlight: 'fg-x' } }, settings: { theme: 'light', fontSize: 18, fontFamily: 'serif', lineSpacing: 2, margins: 2, align: 'left', brightness: 1, volumeKeysTurnPages: false } as never, engineSource: '' });
  expect(html).toContain('const re = /\\S+/g;');
  expect(html).toContain('--hl: hl-x');
  expect(html).toContain('--hl-fg: fg-x');
  expect(html).toContain("case 'follow': follow(cmd.block, cmd.frac, cmd.word, cmd.silent);");
});

test('"% read" follows the narration while listening (no page turns needed) and matches the page after switching to reading (Chunk 9b)', async () => {
  const pct = (v: ReturnType<typeof mount>) => v.getByTestId('reader-footer-percent').props.children as string;
  const view = mount({ positionSeconds: 0.1, playing: true, rate: 1 });
  await ready();
  tick(100);
  // The page has not moved, the narration has: the figure is the spoken word's place, not the page's 0%.
  view.rerender(<Reader {...view.props} readAlong={{ timing, blockPaths, clock: { positionSeconds: 7.1, playing: true, rate: 1 } }} />);
  tick(100);
  expect(pct(view)).toBe('38%'); // word 15 of chapter 1's 28 narrated words, in a 30 + 10 word book
  view.rerender(<Reader {...view.props} readAlong={{ timing, blockPaths, clock: { positionSeconds: ch2Start + 0.1, playing: true, rate: 1 } }} />);
  tick(100);
  // Chapter 2 starts after chapter 1's 30 of 40 words: 75%, plus part of its first word.
  expect(parseInt(pct(view), 10)).toBeGreaterThanOrEqual(75);
  expect(parseInt(pct(view), 10)).toBeLessThan(80);
  // Back in chapter 1 at the same word: switching to reading (a manual turn to the page that word is on) shows the same figure.
  view.rerender(<Reader {...view.props} readAlong={{ timing, blockPaths, clock: { positionSeconds: 7.1, playing: false, rate: 1 } }} />);
  tick(100);
  const listening = pct(view);
  msg({ type: 'page', page: 1, count: 3, offsetPct: 50, user: true });
  expect(view.getByTestId('reader-back-to-narration')).toBeTruthy();
  expect(pct(view)).toBe(listening);
});

test('"% read" keeps the page figure when nothing is narrating', async () => {
  const view = mount(null);
  await ready();
  msg({ type: 'page', page: 2, count: 3, offsetPct: 100, user: true });
  expect(view.getByTestId('reader-footer-percent').props.children).toBe('75%');
});

test('Back to narration sits in the band above the footer (the safe gap over the dock), never over the page', async () => {
  const view = mount({ positionSeconds: 0.1, playing: true, rate: 1 }, {
    insets: { top: 0, bottom: 0 }, renderChapterEnd: () => <Text>Next</Text>,
  });
  await ready();
  tick(100);
  msg({ type: 'page', page: 1, count: 3, offsetPct: 50, user: true });
  const pill = await view.findByTestId('reader-back-to-narration');
  const flat = (style: unknown) => Object.assign({}, ...([style].flat(3) as object[]));
  const pageBottom = flat(view.getByTestId('reader-host-slot').props.style).bottom as number;
  const { bottom } = flat(pill.props.style) as { bottom: number };
  // The pill (44 high) lies wholly between the footer (28) and the page's lower edge.
  expect(bottom).toBeGreaterThanOrEqual(28);
  expect(bottom + 44).toBeLessThanOrEqual(pageBottom);
});
