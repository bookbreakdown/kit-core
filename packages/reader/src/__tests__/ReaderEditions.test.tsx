import { createRef, useEffect, useState } from 'react';
import { Text } from 'react-native';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { fromEcTimings, parallelDocument, type BookDocument, type PositionStore, type ReadingPosition } from '@libraryofages/kit-core';
import { Reader } from '../Reader';
import type { HostCommand, HostMessage } from '../document';
import type { PageHostHandle, PageHostProps } from '../host/types';
import type { EditionCarry, ReaderHandle, ReaderThemes, SettingsStore } from '../types';
import { ecSummaryDocument, ecTextDocument, ecWork } from '../../../kit-core/fixtures/editions/ec-adapter';

// Real EC Genesis (guest GETs 2026-12-01): Brenton and KJV chapters 1-5, the summarized version, and the volume's editions.
const work = ecWork();
const BRENTON = 'ed_ec_v1-brenton', KJV = 'ed_ec_v1-kjv', SUMMARY = 'ed_ec_v1-summary', PARALLEL = 'ed_ec_v1-brenton+kjv';
const brenton = ecTextDocument('v1-brenton', [1, 2, 3, 4, 5], 'ec:v1-brenton');
const kjv = ecTextDocument('v1-kjv', [1, 2, 3, 4, 5], 'ec:v1-kjv');
const docs: Record<string, BookDocument> = {
  [BRENTON]: brenton, [KJV]: kjv, [SUMMARY]: ecSummaryDocument('ec:900001'), [PARALLEL]: parallelDocument(brenton, kjv),
};

const hostApi: { onMessage: ((m: HostMessage) => void) | null; sent: HostCommand[]; mounts: number; html: string } = { onMessage: null, sent: [], mounts: 0, html: '' };
function FakeHost({ onMessage, hostRef, html }: PageHostProps) {
  hostApi.onMessage = onMessage;
  hostApi.html = html;
  useEffect(() => {
    hostApi.mounts += 1;
    const handle: PageHostHandle = { send: (cmd) => { hostApi.sent.push(cmd as HostCommand); } };
    hostRef?.(handle);
    return () => { hostRef?.(null); };
  }, [hostRef]);
  return <Text testID="fake-host">host</Text>;
}
const settingsStore: SettingsStore = { get: async () => null, set: async () => {} };
const theme = (name: string) => ({ name, colors: { background: `bg-${name}`, text: `t-${name}`, muted: `m-${name}`, accent: `a-${name}`, surface: `s-${name}`, border: `b-${name}` }, fonts: { serif: 'serif', sans: 'sans' } });
const themes: ReaderThemes = { light: theme('light'), sepia: theme('sepia'), dark: theme('dark') };
const msg = (m: HostMessage) => act(() => { hostApi.onMessage?.(m); });
const last = (cmd: HostCommand['cmd']) => [...hostApi.sent].reverse().find((c) => c.cmd === cmd);
const positions: PositionStore = { load: async () => null, save: async () => {} };

/** A host app: it keeps the chosen edition and hands the reader that edition's document, as a shell (G5) will. */
function Host({ start, readerRef, onSwitch, onPosition, extra = {} }: { start: string; readerRef: React.RefObject<ReaderHandle | null>; onSwitch(id: string, c: EditionCarry): void; onPosition(p: ReadingPosition): void; extra?: Record<string, unknown> }) {
  const [edition, setEdition] = useState(start);
  return (
    <Reader ref={readerRef} bookId={work.id} document={docs[edition]} themes={themes} positionStore={positions} settingsStore={settingsStore}
      hostComponent={FakeHost} onPositionChange={onPosition}
      editions={work.editions} editionId={edition} onEditionChange={(id, c) => { onSwitch(id, c); setEdition(id); }} {...extra} />
  );
}
function mount(start = BRENTON, extra: Record<string, unknown> = {}) {
  const readerRef = createRef<ReaderHandle>();
  const onSwitch = jest.fn();
  const onPosition = jest.fn();
  const view = render(<Host start={start} readerRef={readerRef} onSwitch={onSwitch} onPosition={onPosition} extra={extra} />);
  return { ...view, readerRef, onSwitch, onPosition };
}
async function ready() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' });
}
function pick(view: ReturnType<typeof mount>, id: string) {
  msg({ type: 'tap', zone: 'center' });
  fireEvent.press(view.getByTestId('reader-editions-button'));
  fireEvent.press(view.getByTestId(`reader-edition-${id}`));
}
beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.mounts = 0; hostApi.html = ''; });

describe('switching edition in place keeps the chapter (chunk 3c.1)', () => {
  test('Genesis Brenton 5:12 → the summary opens at its section for chapter 5 → back to Brenton opens chapter 5 at 5:12', async () => {
    const view = mount();
    await ready();
    msg({ type: 'page', page: 0, count: 6, offsetPct: 0, anchor: '1' });
    act(() => { view.readerRef.current!.goToAnchor('5:12'); });
    await ready();
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: '5:12' });
    expect(hostApi.html).toContain('And Cainan lived an hundred and seventy years');
    // The page reports the first verse starting on it (5:9); the reader still knows it was sent to 5:12.
    msg({ type: 'page', page: 2, count: 6, offsetPct: 40, anchor: '5:9' });

    // The edition list: every edition of the work, the current one marked, each with its kind.
    msg({ type: 'tap', zone: 'center' });
    fireEvent.press(view.getByTestId('reader-editions-button'));
    expect(work.editions.map((e) => view.getByTestId(`reader-edition-${e.id}`).props.accessibilityState?.selected)).toEqual([true, false, false, false, false, false, false]);
    expect(view.getByText('The summarized version')).toBeTruthy();
    expect(view.getByText('Summary')).toBeTruthy();
    expect(view.getByText('Side by side')).toBeTruthy();
    const mountsBefore = hostApi.mounts;
    fireEvent.press(view.getByTestId(`reader-edition-${SUMMARY}`));
    expect(view.onSwitch).toHaveBeenLastCalledWith(SUMMARY, { path: '5:12', chapterIndex: 4 });
    expect(view.queryByTestId('reader-editions')).toBeNull();

    // In place: the reader stays, the page is the summary's, opened at section 5 (the retelling of Genesis 5).
    await ready();
    expect(hostApi.mounts).toBe(mountsBefore + 1);
    expect(hostApi.html).toContain('A family line runs from Adam to Noe.');
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: '5' });
    msg({ type: 'page', page: 3, count: 14, offsetPct: 22, anchor: '4' });
    expect(view.onPosition).toHaveBeenLastCalledWith({ chapterIndex: 0, offsetPct: 22, pageIndex: 3, anchor: { editionRevisionId: 'ec:900001', path: '4' } });

    // Back without moving: Brenton chapter 5, verse 12 (the held place, not the page's first section).
    pick(view, BRENTON);
    expect(view.onSwitch).toHaveBeenLastCalledWith(BRENTON, { path: '5:12', chapterIndex: 0 });
    await ready();
    expect(hostApi.html).toContain('<h3 data-path="5"');
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: '5:12' });
  });

  test('after the reader moves, the page\'s own place is carried: summary section 3 → Brenton chapter 3; the introduction → chapter 1', async () => {
    const view = mount(SUMMARY);
    await ready();
    msg({ type: 'page', page: 2, count: 14, offsetPct: 14, anchor: '3', user: true });
    pick(view, BRENTON);
    expect(view.onSwitch).toHaveBeenLastCalledWith(BRENTON, { path: '3', chapterIndex: 0 });
    await ready();
    expect(hostApi.html).toContain('<h3 data-path="3"');
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: '3' });

    // The summary's introduction has no counterpart: the text opens at the same chapter position's start, nothing guessed.
    pick(view, SUMMARY);
    await ready();
    msg({ type: 'page', page: 1, count: 14, offsetPct: 7, anchor: '3' });
    msg({ type: 'page', page: 0, count: 14, offsetPct: 0, anchor: 'intro.1', user: true });
    hostApi.sent = [];
    pick(view, BRENTON);
    await ready();
    expect(hostApi.html).toContain('<h3 data-path="1"');
    expect(hostApi.sent.filter((c) => c.cmd === 'goToAnchor')).toEqual([]);
    expect(last('goTo')).toEqual({ cmd: 'goTo', page: 0 });
  });

  test('KJV and the parallel edition keep the exact verse; the parallel page draws the second text with the parallel role', async () => {
    const view = mount();
    await ready();
    act(() => { view.readerRef.current!.goToAnchor('5:12'); });
    await ready();
    pick(view, KJV);
    await ready();
    expect(hostApi.html).toContain('And Cainan lived seventy years, and begat Mahalaleel:');
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: '5:12' });
    pick(view, PARALLEL);
    await ready();
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: '5:12' });
    expect(hostApi.html).toMatch(/<p data-path="5:12"[^>]*><sup class="v" data-anchor="5:12">12<\/sup>And Cainan lived an hundred and seventy years, and he begot Maleleel\.<\/p>\s*<p data-role="parallel"[^>]*>And Cainan lived seventy years, and begat Mahalaleel:<\/p>/);
  });

  test('picking the edition already shown changes nothing; one edition, or no host handler, shows no Editions button', async () => {
    const view = mount();
    await ready();
    const mounts = hostApi.mounts;
    pick(view, BRENTON);
    expect(view.onSwitch).not.toHaveBeenCalled();
    expect(hostApi.mounts).toBe(mounts);

    const single = render(<Reader bookId="x" document={brenton} themes={themes} positionStore={positions} settingsStore={settingsStore} hostComponent={FakeHost}
      editions={[work.editions[0]]} editionId={BRENTON} onEditionChange={() => {}} />);
    await ready();
    msg({ type: 'tap', zone: 'center' });
    expect(single.queryByTestId('reader-editions-button')).toBeNull();
    single.unmount();
    const noHandler = render(<Reader bookId="y" document={brenton} themes={themes} positionStore={positions} settingsStore={settingsStore} hostComponent={FakeHost} editions={work.editions} />);
    await ready();
    msg({ type: 'tap', zone: 'center' });
    expect(noHandler.queryByTestId('reader-editions-button')).toBeNull();
  });
});

describe('a switch the host does not carry out (review finding, chunk 3c.1)', () => {
  test('the host refuses the switch and later refetches its document: the reader does not jump to the old carried place', async () => {
    const readerRef = createRef<ReaderHandle>();
    const onSwitch = jest.fn();
    const props = { ref: readerRef, bookId: work.id, themes, positionStore: positions, settingsStore, hostComponent: FakeHost,
      editions: work.editions, editionId: BRENTON, onEditionChange: onSwitch };
    const view = render(<Reader {...props} document={brenton} />);
    await ready();
    act(() => { readerRef.current!.goToAnchor('5:12'); });
    await ready();
    pick(view as unknown as ReturnType<typeof mount>, SUMMARY);
    expect(onSwitch).toHaveBeenCalledWith(SUMMARY, { path: '5:12', chapterIndex: 4 });
    // Refused: the host keeps Brenton. Later it refetches Brenton (a new document object, same edition).
    msg({ type: 'page', page: 0, count: 6, offsetPct: 0, anchor: '5:1', user: true });
    const mounts = hostApi.mounts;
    hostApi.sent = [];
    view.rerender(<Reader {...props} document={{ ...brenton, chapters: [...brenton.chapters] }} />);
    await act(async () => { await Promise.resolve(); });
    expect(hostApi.mounts).toBe(mounts);
    expect(hostApi.sent.filter((c) => c.cmd === 'goToAnchor')).toEqual([]);
    // And a real switch afterwards still lands normally.
    view.rerender(<Reader {...props} editionId={KJV} document={kjv} />);
    await act(async () => { await Promise.resolve(); });
    expect(hostApi.sent.filter((c) => c.cmd === 'goToAnchor')).toEqual([]);
  });
});

describe('the old "Text only" behaviour is gone (chunk 3c.1)', () => {
  test('no Text only control anywhere in the reader: reading is the default, audio is the player\'s Listen', async () => {
    const timing = fromEcTimings(JSON.parse(readFileSync(join(__dirname, '../../../kit-core/fixtures/timing/ec-v1-brenton-ch1-timings.json'), 'utf8')))!;
    const view = mount(BRENTON, { readAlong: { timing, clock: { positionSeconds: 3, playing: true, rate: 1 } } });
    await ready();
    const noTextOnly = () => {
      expect(view.queryAllByText(/text[\s-]*only/i)).toEqual([]);
      expect(view.UNSAFE_root.findAll((n) => typeof n.props?.testID === 'string' && /text[-_]?only/i.test(n.props.testID))).toEqual([]);
      expect(view.UNSAFE_root.findAll((n) => typeof n.props?.accessibilityLabel === 'string' && /text[\s-]*only/i.test(n.props.accessibilityLabel))).toEqual([]);
    };
    noTextOnly();
    // Every chrome surface: the bar, the editions list, contents, go to, settings.
    for (const button of ['reader-editions-button', 'reader-toc-button', 'reader-goto-button', 'reader-settings-button']) {
      msg({ type: 'tap', zone: 'center' });
      fireEvent.press(view.getByTestId(button));
      noTextOnly();
      msg({ type: 'tap', zone: 'left' });
    }
    // No reading mode in the contract either: no prop, label or handler of that name in the package source.
    const src = join(__dirname, '..');
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === '__tests__' ? [] : files(p)) : [p]; });
    const hits = files(src).filter((f) => /\.tsx?$/.test(f)).filter((f) => /textOnly|text_only|mode-text-only|'Text only'/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});
