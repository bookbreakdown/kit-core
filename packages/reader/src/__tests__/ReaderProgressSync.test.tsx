import { createRef, useEffect } from 'react';
import { Text } from 'react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { ProgressSync, chapterFromBlocks, fromEcTimings, type BookDocument, type PositionStore, type ProgressSyncTransport, type ReadingPosition, type SyncRecord, type TocNode } from '@libraryofages/kit-core';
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


/** One account server shared by two devices: last write wins by updatedAt (the PHP SyncProgressService's rule). */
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

describe('progress sync behind its flag (OA-SYNC)', () => {
  test('device A reads to 2:1; device B opens the book at 2:1 (the anchor travels, not the page)', async () => {
    const server = accountServer();
    const a = new ProgressSync({ kv: kv(), transport: server.t, pushDelayMs: 0 });
    const b = new ProgressSync({ kv: kv(), transport: server.t, pushDelayMs: 0 });
    const viewA = render(<Reader bookId="ec-genesis" document={genesis} themes={themes} progressSync={a} settingsStore={settingsStore} hostComponent={FakeHost} />);
    await ready();
    msg({ type: 'page', page: 1, count: 3, offsetPct: 50, anchor: '2:1', user: true });
    // leaving the book flushes the place into the sync and pushes it
    viewA.unmount();
    await act(async () => { await a.sync(); });
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual(expect.objectContaining({ anchor: { editionRevisionId: 'ec:2', path: '2:1' } }));

    hostApi.onMessage = null; hostApi.sent = [];
    render(<Reader bookId="ec-genesis" document={genesis} themes={themes} progressSync={b} settingsStore={settingsStore} hostComponent={FakeHost} />);
    await ready();
    expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goToAnchor', path: '2:1' });
  });

  test('the app going to the background pushes the place at once (no waiting for the debounce)', async () => {
    const server = accountServer();
    const a = new ProgressSync({ kv: kv(), transport: server.t, pushDelayMs: 60_000 });
    const listeners: Array<(s: string) => void> = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, l: (s: string) => void) => { listeners.push(l); return { remove: () => {} }; }) as never);
    try {
      render(<Reader bookId="ec-genesis" document={genesis} themes={themes} progressSync={a} settingsStore={settingsStore} hostComponent={FakeHost} />);
      await ready();
      msg({ type: 'page', page: 3, count: 6, offsetPct: 60, anchor: '1:12', user: true });
      expect(server.rows.size).toBe(0);
      await act(async () => { listeners.forEach((l) => l('background')); });
      await waitFor(() => expect(server.rows.get('reading|ec-genesis')?.value).toEqual(expect.objectContaining({ anchor: { editionRevisionId: 'ec:2', path: '1:12' } })));
    } finally { spy.mockRestore(); }
  });

  test('flag off: the host positionStore is used exactly as before; neither store throws a clear error', async () => {
    const positions = store({ chapterIndex: 0, offsetPct: 10, pageIndex: 1 });
    mount(genesis, {}, positions);
    await ready();
    expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goTo', page: 1 });
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => render(<Reader bookId="b" document={genesis} themes={themes} settingsStore={settingsStore} hostComponent={FakeHost} />)).toThrow('Reader needs a positionStore');
    } finally { err.mockRestore(); }
  });
});
