import { createRef, useEffect } from 'react';
import { Text } from 'react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, render, waitFor } from '@testing-library/react-native';
import { ProgressSync, chapterFromBlocks, type BookDocument, type PlaybackClock, type PositionStore, type ProgressSyncTransport, type ReadingPosition, type SyncRecord, type Timing } from '@libraryofages/kit-core';
import { Reader } from '../Reader';
import type { HostCommand, HostMessage } from '../document';
import type { PageHostHandle, PageHostProps } from '../host/types';
import type { ReaderHandle, ReaderThemes, SettingsStore } from '../types';

const FIX = join(__dirname, '../../../kit-core/fixtures');
const json = (rel: string) => JSON.parse(readFileSync(join(FIX, rel), 'utf8'));
const ec = json('timing/ec-v1-brenton-ch1-chapter.json').data as { chapter_label: string; verses: Array<{ anchor: string; display_number: string; text: string }> };

// Genesis as the content API will hand it over: chapter 1 is the real Brenton text (31 verses), chapter 2 a short stub.
const genesis: BookDocument = { title: 'Genesis', finishChapterIndex: null, revisionId: 'ec:2', chapters: [
  chapterFromBlocks(0, ec.chapter_label, [{ markdown: `### ${ec.chapter_label}`, path: '1' }, ...ec.verses.map((v) => ({ markdown: v.text, path: v.anchor, verse: v.display_number }))]),
  chapterFromBlocks(1, 'Chapter 2', [{ markdown: '### Chapter 2', path: '2' }, { markdown: 'And the heavens and the earth were finished.', path: '2:1', verse: true }]),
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

const slowed = (t: ProgressSyncTransport, ms: number): ProgressSyncTransport => ({ ...t,
  pull: async (c) => { await new Promise((r) => setTimeout(r, ms)); return t.pull(c); } });
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const later = { kind: 'reading', key: 'ec-genesis', updatedAt: Date.now() - 60_000,
  value: { chapterIndex: 1, offsetPct: 80, pageIndex: 3, anchor: { editionRevisionId: 'ec:2', path: '2:1' } } } as SyncRecord;
const open = (sync: ProgressSync, extra: Record<string, unknown> = {}) => render(<Reader bookId="ec-genesis" document={genesis} themes={themes}
  progressSync={sync} settingsStore={settingsStore} hostComponent={FakeHost} {...extra} />);
const firstPage: HostMessage = { type: 'page', page: 0, count: 6, offsetPct: 0, anchor: '1' };
const onLaterChapter = () => hostApi.html.includes('data-anchor="2:1"');
jest.setTimeout(30000);

describe('RDR-1: a place is saved once the reader has moved, and a late sync wins until then', () => {
  async function slowOpen(extra: Record<string, unknown> = {}) {
    const server = accountServer();
    await server.t.push([later]);
    const sync = new ProgressSync({ kv: kv(), transport: slowed(server.t, 600), pushDelayMs: 50, loadTimeoutMs: 100 });
    const view = open(sync, extra);
    await wait(200);
    msg({ type: 'ready' });
    msg(firstPage); // the page's own first layout report, not the reader
    return { server, sync, view, saved: () => server.rows.get('reading|ec-genesis')?.value };
  }

  test('a first sync slower than the opening: the account keeps its place and the reader goes there', async () => {
    const { saved, view } = await slowOpen();
    await wait(900);
    expect(onLaterChapter()).toBe(true);
    msg({ type: 'ready' });
    expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goToAnchor', path: '2:1' });
    msg({ type: 'page', page: 1, count: 2, offsetPct: 100, anchor: '2:1' });
    await wait(2500);
    view.unmount();
    await wait(200);
    expect(saved()).toEqual(later.value);
  });

  test('a stale place on the device, offline at open: nothing is saved over the newer one when it is back online', async () => {
    const server = accountServer();
    await server.t.push([later]);
    let online = false;
    const offline = () => { if (!online) throw new Error('offline'); };
    const t: ProgressSyncTransport = { ...server.t, pull: async (c) => { offline(); return server.t.pull(c); }, push: async (r) => { offline(); return server.t.push(r); } };
    const device = kv();
    const old = new ProgressSync({ kv: device, transport: t, pushDelayMs: 0, now: () => Date.now() - 86_400_000 });
    await old.set('reading', 'ec-genesis', { chapterIndex: 0, offsetPct: 20, pageIndex: 1, anchor: { editionRevisionId: 'ec:2', path: '1:3' } });
    const sync = new ProgressSync({ kv: device, transport: t, pushDelayMs: 50, loadTimeoutMs: 100 });
    open(sync);
    await wait(200);
    msg({ type: 'ready' });
    msg({ type: 'page', page: 2, count: 9, offsetPct: 22, anchor: '1:3' }); // same verse, another page number after a font change
    await wait(2300);
    online = true;
    await act(async () => { await sync.sync(); });
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual(later.value);
    expect(onLaterChapter()).toBe(true);
  });

  test('a sync switched on after the book opened still brings the reader to the account place', async () => {
    const server = accountServer();
    await server.t.push([later]);
    const sync = new ProgressSync({ kv: kv(), transport: server.t, pushDelayMs: 50 });
    const local = store();
    const ui = (on: ProgressSync | null) => <Reader bookId="ec-genesis" document={genesis} themes={themes} progressSync={on}
      positionStore={on ? undefined : local.s} settingsStore={settingsStore} hostComponent={FakeHost} />;
    const view = render(ui(null));
    await ready();
    msg(firstPage);
    await act(async () => { await sync.sync(); }); // the place is already on the device: no change will be announced
    view.rerender(ui(sync));
    await wait(100);
    expect(onLaterChapter()).toBe(true);
    msg({ type: 'ready' });
    msg({ type: 'page', page: 1, count: 2, offsetPct: 100, anchor: '2:1' });
    await wait(2300);
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual(later.value);
  });

  test('a reader who turned a page first stays there, and that page is saved', async () => {
    const { saved } = await slowOpen();
    msg({ type: 'page', page: 1, count: 6, offsetPct: 20, anchor: '1:7', user: true });
    await wait(3000);
    expect(onLaterChapter()).toBe(false);
    expect(saved()).toEqual(expect.objectContaining({ chapterIndex: 0, anchor: { editionRevisionId: 'ec:2', path: '1:7' } }));
  });

  test.each([
    ['a hardware key', (ref: ReaderHandle) => ref.onVolumeKey('down')],
    ['a contents or go-to pick', (ref: ReaderHandle) => { ref.goToAnchor('1:9'); }],
    ['a jump along the book', (ref: ReaderHandle) => ref.goToPct(10)],
  ])('%s counts as a move', async (_name, move) => {
    const ref = createRef<ReaderHandle>();
    const { saved } = await slowOpen({ ref, settingsStore: { get: async (k: string) => (k === 'reader.settings' ? JSON.stringify({ volumeKeysTurnPages: true }) : null), set: async () => {} } });
    act(() => move(ref.current!));
    msg({ type: 'page', page: 2, count: 6, offsetPct: 30, anchor: '1:9' });
    await wait(3000);
    expect(onLaterChapter()).toBe(false);
    expect(saved()).toEqual(expect.objectContaining({ chapterIndex: 0, offsetPct: 30 }));
  });

  test('the end of a chapter leads to the next one and the last page of the book is saved', async () => {
    const server = accountServer();
    const sync = new ProgressSync({ kv: kv(), transport: server.t, pushDelayMs: 50 });
    const onBookEnd = jest.fn();
    open(sync, { onBookEnd });
    await ready();
    msg({ ...firstPage, count: 1 } as HostMessage);
    await wait(2300);
    expect(server.rows.size).toBe(0); // a new book: opening it saves nothing
    msg({ type: 'edge', direction: 'next' });
    msg({ type: 'ready' });
    msg({ type: 'page', page: 0, count: 2, offsetPct: 0, anchor: '2' });
    msg({ type: 'page', page: 1, count: 2, offsetPct: 100, anchor: '2:1', user: true });
    msg({ type: 'edge', direction: 'next' });
    expect(onBookEnd).toHaveBeenCalledTimes(1);
    await wait(2300);
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual({ chapterIndex: 1, offsetPct: 100, pageIndex: 1, anchor: { editionRevisionId: 'ec:2', path: '2:1' } });
  });

  test('opened by a link: a late place does not pull the reader off the linked verse, and nothing is saved until a move', async () => {
    const { saved } = await slowOpen({ initialAnchor: '1:12' });
    await wait(3000);
    expect(onLaterChapter()).toBe(false);
    expect(saved()).toEqual(later.value);
    msg({ type: 'page', page: 4, count: 6, offsetPct: 80, anchor: '1:20', user: true });
    await wait(2500);
    expect(saved()).toEqual(expect.objectContaining({ anchor: { editionRevisionId: 'ec:2', path: '1:20' } }));
  });

  test('a link the app applies after opening is a link too', async () => {
    const ref = createRef<ReaderHandle>();
    const { saved } = await slowOpen({ ref });
    act(() => { ref.current!.goToAnchor('1:12', { fromRoute: 'link' }); });
    msg({ type: 'page', page: 3, count: 6, offsetPct: 60, anchor: '1:12' });
    await wait(3000);
    expect(onLaterChapter()).toBe(false);
    expect(saved()).toEqual(later.value);
  });

  const timing: Timing = { v: 2, revisionId: 'ec:2', audioSha256: 'a', granularity: 'word', tokens: [['In', 0, 1, '1:1', 0], ['the', 1, 200, '1:1', 1]] };
  const clock = (playing: boolean): PlaybackClock => ({ positionSeconds: 0.2, playing, rate: 1, playRevision: 0 });

  test('listening is a move: the narrated page is saved even when it never turns', async () => {
    const { saved } = await slowOpen({ readAlong: { timing, clock: clock(true) } });
    msg({ type: 'page', page: 0, count: 6, offsetPct: 0, anchor: '1:1' });
    await wait(3000);
    expect(onLaterChapter()).toBe(false);
    expect(saved()).toEqual(expect.objectContaining({ chapterIndex: 0, anchor: { editionRevisionId: 'ec:2', path: '1:1' } }));
  });

  test('a paused recording moves nobody', async () => {
    const { saved } = await slowOpen({ readAlong: { timing, clock: clock(false) } });
    await wait(3000);
    expect(saved()).toEqual(later.value);
  });

  test('the host still hears every page, moved or not', async () => {
    const onPositionChange = jest.fn();
    await slowOpen({ onPositionChange });
    expect(onPositionChange).toHaveBeenCalledWith(expect.objectContaining({ chapterIndex: 0, pageIndex: 0 }));
  });

  test('one sync bringing two places for the book ends on the last one', async () => {
    const at = (chapterIndex: number, ago: number): SyncRecord => ({ kind: 'reading', key: 'ec-genesis', updatedAt: Date.now() - ago,
      value: { chapterIndex, pageIndex: 0, offsetPct: 0, anchor: { editionRevisionId: 'ec:2', path: `${chapterIndex + 1}:1` } } });
    const server = accountServer();
    const device = kv();
    const offline = async () => { throw new Error('offline'); };
    const before = new ProgressSync({ kv: device, transport: { ...server.t, push: offline, pull: offline }, pushDelayMs: 0, now: () => Date.now() - 900_000 });
    await before.set('reading', 'ec-genesis', at(0, 0).value as ReadingPosition); // never sent
    await server.t.push([at(1, 600_000)]); // another device: chapter 2
    let answer!: () => void; const held = new Promise<void>((r) => { answer = r; });
    const sync = new ProgressSync({ kv: device, pushDelayMs: 0, loadTimeoutMs: 100, transport: { ...server.t,
      push: async (rs) => { await held; const a = await server.t.push(rs); await server.t.push([at(0, 1000)]); return a; } } }); // and back to 1
    open(sync);
    await wait(300);
    msg({ type: 'ready' });
    msg(firstPage);
    answer();
    await wait(500);
    expect(onLaterChapter()).toBe(false);
    expect(server.rows.get('reading|ec-genesis')?.value).toEqual(at(0, 0).value);
  });

  test('a one-page book read to its end keeps its place', async () => {
    const onBookEnd = jest.fn();
    const view = mount({ ...genesis, chapters: [genesis.chapters[1]] }, { onBookEnd, saveOnOpen: false });
    await ready();
    msg({ type: 'page', page: 0, count: 1, offsetPct: 0, anchor: '2' });
    msg({ type: 'edge', direction: 'next' });
    expect(onBookEnd).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(view.saved).toEqual([expect.objectContaining({ pageIndex: 0 })]);
  });

  test('carried from another edition, the nearest passage opens; the same path as a plain link does not', async () => {
    const summary: BookDocument = { ...genesis, revisionId: 'sum', chapters: [chapterFromBlocks(0, 'One', [{ markdown: 'A.', path: '1' }]), chapterFromBlocks(1, 'Two', [{ markdown: 'B.', path: '2' }])] };
    const view = mount(summary, { initialAnchor: '2:7', initialAnchorFrom: { from: 'edition' }, saveOnOpen: false });
    await ready();
    expect(hostApi.html).toContain('data-path="2"');
    view.unmount();
    mount(summary, { initialAnchor: '2:7', saveOnOpen: false });
    await ready();
    expect(hostApi.html).toContain('data-path="1"');
  });

  test('without the sync the host store decides: it is written on opening unless the host turns that off', async () => {
    const on = store();
    const view = mount(genesis, {}, on);
    await ready();
    msg(firstPage);
    view.unmount();
    expect(on.saved).toHaveLength(1);

    hostApi.onMessage = null;
    const off = store();
    const second = mount(genesis, { saveOnOpen: false }, off);
    await ready();
    msg(firstPage);
    await wait(2300);
    expect(off.saved).toEqual([]);
    msg({ type: 'page', page: 1, count: 6, offsetPct: 20, anchor: '1:7', user: true });
    second.unmount();
    expect(off.saved).toEqual([expect.objectContaining({ pageIndex: 1 })]);
  });
});
