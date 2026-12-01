import { createRef, useEffect } from 'react';
import { Text } from 'react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { chapterFromBlocks, fromEcTimings, type BookDocument, type PositionStore, type ReadingPosition, type TocNode } from '@libraryofages/kit-core';
import { Reader } from '../Reader';
import { buildReaderDocument, type HostCommand, type HostMessage } from '../document';
import { chapterBlockPaths, renderChapterHtml } from '../markdown';
import { documentBlockPaths } from '../readAlong';
import type { PageHostHandle, PageHostProps } from '../host/types';
import type { ReaderHandle, ReaderThemes, SettingsStore } from '../types';

const FIX = join(__dirname, '../../../kit-core/fixtures');
const json = (rel: string) => JSON.parse(readFileSync(join(FIX, rel), 'utf8'));
const ec = json('timing/ec-v1-brenton-ch1-chapter.json').data as { chapter_label: string; verses: Array<{ anchor: string; display_number: string; text: string }> };
const aq = json('anchors/aq-article-I-2-3.json') as { part: string; part_name: string; question: number; question_title: string; article: number; title: string; blocks: Array<{ index: number; text: string }> };

// Genesis as the content API will hand it over: chapter 1 is the real Brenton text (31 verses), chapter 2 a short stub.
const genesis: BookDocument = { title: 'Genesis', finishChapterIndex: null, revisionId: 'ec:2', chapters: [
  chapterFromBlocks(0, ec.chapter_label, [{ markdown: `### ${ec.chapter_label}`, path: '1' }, ...ec.verses.map((v) => ({ markdown: v.text, path: v.anchor, verse: v.display_number }))]),
  chapterFromBlocks(1, 'Chapter 2', [{ markdown: '### Chapter 2', path: '2' }, { markdown: 'And the heavens and the earth were finished.', path: '2:1', verse: true }]),
] };
const base = `${aq.part}.${aq.question}.${aq.article}`;
const summa: BookDocument = { title: aq.question_title, finishChapterIndex: null, revisionId: 'aq:summa-1920',
  chapters: [chapterFromBlocks(0, aq.title, aq.blocks.map((b) => (b.index === 0 ? { markdown: `### ${b.text}`, path: base } : { markdown: b.text, path: `${base}.${b.index}` })))],
  toc: [{ id: aq.part, title: aq.part_name, chapterIndex: 0, children: [{ id: `${aq.part}.${aq.question}`, title: aq.question_title, chapterIndex: 0, children: [
    { id: base, title: aq.title, chapterIndex: 0, path: base, children: [] }] }] }] as TocNode[] };
const plain: BookDocument = { title: 'Plain', finishChapterIndex: null, chapters: [
  { index: 0, title: 'One', markdown: 'First paragraph.\n\nSecond paragraph.', wordCount: 4 },
] };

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

function store(initial: ReadingPosition | null = null) {
  const saved: ReadingPosition[] = [];
  const s: PositionStore = { load: async () => initial, save: async (_id, p) => { saved.push(p); } };
  return { s, saved };
}
function mount(doc: BookDocument, extra: Record<string, unknown> = {}, positions = store()) {
  const ref = createRef<ReaderHandle>();
  const onPositionChange = jest.fn();
  const utils = render(<Reader ref={ref} bookId="b" document={doc} themes={themes} positionStore={positions.s} settingsStore={settingsStore}
    hostComponent={FakeHost} onPositionChange={onPositionChange} {...extra} />);
  return { ...utils, ref, onPositionChange, saved: positions.saved };
}
async function ready() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' });
}
beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.mounts = 0; hostApi.html = ''; });

describe('verse numbers in the page (chunk 3a.1, renderer side)', () => {
  test('EC Genesis 1: 31 superscript verse numbers, each carrying its anchor; every block carries its path', () => {
    const html = renderChapterHtml(genesis.chapters[0].markdown);
    const sups = [...html.matchAll(/<sup class="v" data-anchor="([^"]+)">([^<]+)<\/sup>/g)].map((m) => [m[1], m[2]]);
    expect(sups).toEqual(ec.verses.map((v) => [v.anchor, v.display_number]));
    expect(html).toContain('<h3 data-path="1" class="text-xl font-semibold text-center mt-6 mb-3">Chapter 1</h3>');
    expect(html).toContain(`<p data-path="1:26" class="mb-4"><sup class="v" data-anchor="1:26">26</sup>${ec.verses[25].text.replace(/"/g, '&quot;')}</p>`);
    expect(html).not.toMatch(/\{v:|\{#/);
    expect(chapterBlockPaths(genesis.chapters[0].markdown)).toEqual(['1', ...ec.verses.map((v) => v.anchor)]);
  });

  test('a Summa article: every paragraph carries its path and no number is drawn', () => {
    const html = renderChapterHtml(summa.chapters[0].markdown);
    expect(chapterBlockPaths(summa.chapters[0].markdown)).toEqual([base, ...aq.blocks.slice(1).map((b) => `${base}.${b.index}`)]);
    expect(html).not.toContain('<sup');
    expect(html).not.toMatch(/\{#/);
  });

  test('verse numbers take the ornament token and can be switched off; the anchors stay', () => {
    const t = { ...themes.light, colors: { ...themes.light.colors, ornament: 'orn-light' } };
    const settings = { theme: 'light' as const, fontSize: 18, fontFamily: 'serif' as const, lineSpacing: 2 as const, margins: 2 as const, align: 'left' as const, brightness: 1, volumeKeysTurnPages: false };
    const on = buildReaderDocument({ bodyHtml: '', theme: t, settings, engineSource: '' });
    expect(on).toContain('--orn: orn-light');
    expect(on).not.toContain('sup.v { display: none; }');
    expect(buildReaderDocument({ bodyHtml: '', theme: t, settings, engineSource: '', verseNumbers: false })).toContain('sup.v { display: none; }');
  });

  test('read-along defaults its block paths from the document: verse paths where the text is anchored, paragraph keys elsewhere', () => {
    const timing = fromEcTimings(json('timing/ec-v1-brenton-ch1-timings.json'))!;
    const paths = documentBlockPaths(genesis);
    expect(paths[0]).toEqual(['1', ...ec.verses.map((v) => v.anchor)]);
    expect(new Set(timing.tokens.map((t) => t[3])).size).toBe(32);
    expect(timing.tokens.every((t) => paths[0].includes(t[3]))).toBe(true);
    expect(documentBlockPaths(plain)[0]).toEqual([expect.stringMatching(/^\d+:[0-9a-f]{8}$/), expect.stringMatching(/^\d+:[0-9a-f]{8}$/)]);
  });
});

describe('go to an anchor (chunk 3a.2)', () => {
  test('goToAnchor("1:26") asks the page for verse 26; the page it lands on is recorded with the anchor', async () => {
    const view = mount(genesis);
    await ready();
    msg({ type: 'page', page: 0, count: 6, offsetPct: 0, anchor: '1' });
    let ok = false;
    act(() => { ok = view.ref.current!.goToAnchor('1:26'); });
    expect(ok).toBe(true);
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: '1:26' });
    msg({ type: 'page', page: 4, count: 6, offsetPct: 80, anchor: '1:26' });
    expect(view.onPositionChange).toHaveBeenLastCalledWith({ chapterIndex: 0, offsetPct: 80, pageIndex: 4, anchor: { editionRevisionId: 'ec:2', path: '1:26' } });
    // "Back to" returns to where the jump started.
    msg({ type: 'tap', zone: 'center' });
    expect(view.getByTestId('reader-back-pill')).toBeTruthy();
  });

  test('relayout keeps it: a text-size change sends the new settings and the page answers on verse 26 again', async () => {
    const view = mount(genesis);
    await ready();
    act(() => { view.ref.current!.goToAnchor('1:26'); });
    msg({ type: 'page', page: 4, count: 6, offsetPct: 80, anchor: '1:26' });
    msg({ type: 'tap', zone: 'center' });
    fireEvent.press(view.getByTestId('reader-settings-button'));
    const before = hostApi.sent.length;
    fireEvent.press(view.getByTestId('settings-font-up'));
    await waitFor(() => expect(hostApi.sent.slice(before).some((c) => c.cmd === 'setSettings')).toBe(true));
    // The page document re-applies the held anchor after relayout (proven in Chromium: e2e/anchors.spec.mjs); the reader
    // keeps the chapter and records the anchor the page reports.
    msg({ type: 'page', page: 6, count: 9, offsetPct: 75, anchor: '1:26' });
    expect(hostApi.mounts).toBe(1);
    expect(view.onPositionChange).toHaveBeenLastCalledWith(expect.objectContaining({ chapterIndex: 0, anchor: { editionRevisionId: 'ec:2', path: '1:26' } }));
  });

  test('an anchor in another chapter changes chapter and goes to it on ready; an unknown anchor does nothing', async () => {
    const view = mount(genesis);
    await ready();
    let ok = true;
    act(() => { ok = view.ref.current!.goToAnchor('9:99'); });
    expect(ok).toBe(false);
    expect(last('goToAnchor')).toBeUndefined();
    act(() => { view.ref.current!.goToAnchor('2:1'); });
    await waitFor(() => expect(hostApi.mounts).toBe(2));
    msg({ type: 'ready' });
    expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goToAnchor', path: '2:1' });
  });

  test('a saved anchor is restored before the saved page; one from another revision falls back to the page', async () => {
    const stale = { chapterIndex: 0, offsetPct: 10, pageIndex: 1 };
    mount(genesis, {}, store({ ...stale, anchor: { editionRevisionId: 'ec:2', path: '2:1' } }));
    await ready();
    expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goToAnchor', path: '2:1' });
    expect(hostApi.html).toContain('data-anchor="2:1"');

    hostApi.onMessage = null; hostApi.sent = [];
    mount(genesis, {}, store({ ...stale, anchor: { editionRevisionId: 'ec:1', path: '2:1' } }));
    await ready();
    expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goTo', page: 1 });
  });

  test('Go to: chapter › verse grids; picking 26 goes to the anchor', async () => {
    const view = mount(genesis);
    await ready();
    msg({ type: 'tap', zone: 'center' });
    fireEvent.press(view.getByTestId('reader-goto-button'));
    expect(view.getByTestId('reader-goto-step').props.children).toBe('Chapter');
    const sel = view.getByTestId('reader-goto-chapter-0').props;
    expect(sel['aria-selected'] === true || sel.accessibilityState?.selected === true).toBe(true);
    fireEvent.press(view.getByTestId('reader-goto-chapter-0'));
    expect(view.getByTestId('reader-goto-step').props.children).toBe('Verse');
    expect(view.getByTestId('reader-goto-crumbs').props.children).toBe('Go to › Chapter 1');
    expect(view.getAllByTestId(/^reader-goto-verse-/)).toHaveLength(31);
    fireEvent.press(view.getByTestId('reader-goto-back'));
    fireEvent.press(view.getByTestId('reader-goto-chapter-0'));
    fireEvent.press(view.getByTestId('reader-goto-verse-1:26'));
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: '1:26' });
    expect(view.queryByTestId('reader-goto')).toBeNull();
  });

  test('Go to with books: the book step lists the tree\'s groups', async () => {
    const bible: BookDocument = { ...genesis, chapters: genesis.chapters.map((c, i) => ({ ...c, partTitle: i === 0 ? 'Genesis' : 'Exodus' })) };
    const view = mount(bible);
    await ready();
    msg({ type: 'tap', zone: 'center' });
    fireEvent.press(view.getByTestId('reader-goto-button'));
    expect(view.getByTestId('reader-goto-step').props.children).toBe('Book');
    fireEvent.press(view.getByTestId('reader-goto-book-1'));
    expect(view.getByTestId('reader-goto-crumbs').props.children).toBe('Go to › Exodus');
    expect(view.queryByTestId('reader-goto-chapter-0')).toBeNull();
    fireEvent.press(view.getByTestId('reader-goto-chapter-1'));
    fireEvent.press(view.getByTestId('reader-goto-verse-2:1'));
    await waitFor(() => expect(hostApi.mounts).toBe(2));
    msg({ type: 'ready' });
    expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goToAnchor', path: '2:1' });
  });

  test('the tree TOC: Part › Question › Article; the article opens at its anchor', async () => {
    const view = mount(summa);
    await ready();
    msg({ type: 'tap', zone: 'center' });
    expect(view.queryByTestId('reader-goto-button')).toBeNull(); // no verses: no Go to
    fireEvent.press(view.getByTestId('reader-toc-button'));
    expect(view.getByTestId(`reader-toc-group-${aq.part}`).props.accessibilityState).toEqual({ expanded: true });
    expect(view.getByTestId(`reader-toc-group-${aq.part}.${aq.question}`)).toBeTruthy();
    fireEvent.press(view.getByTestId(`reader-toc-node-${base}`));
    expect(last('goToAnchor')).toEqual({ cmd: 'goToAnchor', path: base });
    // Folding a group hides what it holds.
    msg({ type: 'tap', zone: 'center' });
    fireEvent.press(view.getByTestId('reader-toc-button'));
    fireEvent.press(view.getByTestId(`reader-toc-group-${aq.part}`));
    expect(view.queryByTestId(`reader-toc-node-${base}`)).toBeNull();
  });

  test('plain text (LOA) is unchanged: no Go to, and the position has no anchor field', async () => {
    const view = mount(plain);
    await ready();
    msg({ type: 'page', page: 0, count: 2, offsetPct: 0 });
    expect(view.onPositionChange).toHaveBeenLastCalledWith({ chapterIndex: 0, offsetPct: 0, pageIndex: 0 });
    msg({ type: 'tap', zone: 'center' });
    expect(view.queryByTestId('reader-goto-button')).toBeNull();
    const body = hostApi.html.slice(hostApi.html.indexOf('<div id="column">'), hostApi.html.indexOf('<div id="dim">'));
    expect(body).toContain('First paragraph.');
    expect(body).not.toMatch(/data-path|data-anchor/);
  });
});
