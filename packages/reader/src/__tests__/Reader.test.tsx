import { createRef, useEffect } from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { BookDocument, PositionStore, ReadingPosition } from '@libraryofages/kit-core';
import { Reader } from '../Reader';
import type { HostMessage } from '../document';
import type { PageHostHandle, PageHostProps } from '../host/types';
import type { ReaderHandle, ReaderThemes, SettingsStore } from '../types';

// --- fakes ----------------------------------------------------------------------------
const hostApi: { onMessage: ((m: HostMessage) => void) | null; sent: unknown[]; mounts: number; html: string } = { onMessage: null, sent: [], mounts: 0, html: '' };

function FakeHost({ onMessage, hostRef, html }: PageHostProps) {
  hostApi.onMessage = onMessage;
  hostApi.html = html;
  useEffect(() => {
    hostApi.mounts += 1;
    const handle: PageHostHandle = { send: (cmd) => { hostApi.sent.push(cmd); } };
    hostRef?.(handle);
    return () => { hostRef?.(null); };
  }, [hostRef]);
  return <Text testID="fake-host">host</Text>;
}

function memorySettings(initial: Record<string, string> = {}): SettingsStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => { data.set(k, v); } };
}

function memoryPositions(initial: ReadingPosition | null = null): PositionStore & { saved: ReadingPosition[] } {
  const saved: ReadingPosition[] = [];
  return { saved, load: async () => initial, save: async (_id, p) => { saved.push(p); } };
}

const theme = (name: string) => ({ name, colors: { background: `bg-${name}`, text: `t-${name}`, muted: `m-${name}`, accent: `a-${name}`, surface: `s-${name}`, border: `b-${name}` }, fonts: { serif: 'serif', sans: 'sans' } });
const themes: ReaderThemes = { light: theme('light'), sepia: theme('sepia'), dark: theme('dark') };

const document: BookDocument = {
  title: 'Three',
  chapters: [
    { index: 0, title: 'One', markdown: '### One\n\n' + 'alpha '.repeat(400), wordCount: 401 },
    { index: 1, title: 'Two', markdown: '### Two\n\n' + 'beta '.repeat(400), wordCount: 401 },
    { index: 2, title: 'Notes', markdown: '### Notes\n\n' + 'gamma '.repeat(100), wordCount: 101 },
  ],
  finishChapterIndex: 1,
};

const msg = (m: HostMessage) => act(() => { hostApi.onMessage?.(m); });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const ready = async () => { await settle(); await waitFor(() => expect(hostApi.onMessage).not.toBeNull()); msg({ type: 'ready' }); };

beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.mounts = 0; });

function mount(extra: Partial<React.ComponentProps<typeof Reader>> = {}, settings = memorySettings(), positions = memoryPositions()) {
  const ref = createRef<ReaderHandle>();
  const utils = render(
    <Reader ref={ref} bookId="b1" document={document} themes={themes} positionStore={positions} settingsStore={settings} hostComponent={FakeHost} {...extra} />,
  );
  return { ...utils, ref, settings, positions };
}

// --- tests ----------------------------------------------------------------------------
test('footer reads like Kindle: time left in book with the percent on the right; a tap cycles chapter time, then page', async () => {
  const { getByTestId } = mount();
  await ready();
  msg({ type: 'page', page: 1, count: 5, offsetPct: 25 });
  expect(String(getByTestId('reader-footer-text').props.children)).toMatch(/^(\d+ hrs? )?\d+ mins? left in book$|^less than a min left in book$/);
  expect(getByTestId('reader-footer-percent').props.children).toBe('11%');
  fireEvent.press(getByTestId('reader-footer'));
  expect(String(getByTestId('reader-footer-text').props.children)).toMatch(/left in chapter$/);
  fireEvent.press(getByTestId('reader-footer'));
  expect(getByTestId('reader-footer-text').props.children).toBe('2 of 5 in chapter');
  expect(getByTestId('reader-footer-percent').props.children).toBe('11%');
});

test('insets keep the page, footer and bars clear of the status and gesture bars; chrome changes are reported', async () => {
  const onChromeChange = jest.fn();
  const { getByTestId } = mount({ insets: { top: 40, bottom: 24 }, onChromeChange });
  await ready();
  const slot = getByTestId('reader-host-slot');
  expect(slot.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ top: 40 })]));
  expect(getByTestId('reader-footer').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ bottom: 24 })]));
  expect(onChromeChange).toHaveBeenLastCalledWith(false);
  msg({ type: 'tap', zone: 'center' });
  expect(onChromeChange).toHaveBeenLastCalledWith(true);
  expect(getByTestId('reader-topbar').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ paddingTop: 40 })]));
});

test('host actions appear in the top bar and fire', async () => {
  const onPress = jest.fn();
  const { getByTestId } = mount({ topActions: [{ key: 'library', label: 'Add to Library', onPress }] });
  await ready();
  msg({ type: 'tap', zone: 'center' });
  fireEvent.press(getByTestId('reader-action-library'));
  expect(onPress).toHaveBeenCalled();
});

test('a host that drives screen brightness gets the setting and the page is never dimmed', async () => {
  const onBrightness = jest.fn();
  const settings = memorySettings();
  await settings.set('reader.settings', JSON.stringify({ brightness: 0.6 }));
  mount({ onBrightness }, settings);
  await ready();
  await waitFor(() => expect(onBrightness).toHaveBeenCalledWith(0.6));
  expect(hostApi.html).toContain('--dim: 0;');
});

test('chrome is hidden by default; a centre tap shows the top bar; a right tap hides it', async () => {
  const { queryByTestId, getByTestId } = mount();
  await ready();
  expect(queryByTestId('reader-topbar')).toBeNull();
  msg({ type: 'tap', zone: 'center' });
  expect(getByTestId('reader-topbar')).toBeTruthy();
  expect(getByTestId('reader-bottombar')).toBeTruthy();
  msg({ type: 'tap', zone: 'right' });
  expect(queryByTestId('reader-topbar')).toBeNull();
});

test('crossing the last page moves to the next chapter (onChapterEnd) and onBookEnd fires exactly once', async () => {
  const onChapterEnd = jest.fn();
  const onBookEnd = jest.fn();
  const onChapterChange = jest.fn();
  const { getByTestId } = mount({ onChapterEnd, onBookEnd, onChapterChange });
  await ready();
  msg({ type: 'page', page: 4, count: 5, offsetPct: 100 });
  msg({ type: 'edge', direction: 'next' });
  expect(onChapterEnd).toHaveBeenCalledWith(0);
  expect(onChapterChange).toHaveBeenCalledWith(1);
  await waitFor(() => expect(hostApi.mounts).toBe(2));
  msg({ type: 'ready' });
  expect(hostApi.sent).toContainEqual({ cmd: 'goTo', page: 0 });
  msg({ type: 'page', page: 0, count: 3, offsetPct: 0 });
  fireEvent.press(getByTestId('reader-footer'));
  fireEvent.press(getByTestId('reader-footer'));
  expect(getByTestId('reader-footer-text').props.children).toBe('1 of 3 in chapter');
  // back-crossing lands on the previous chapter's last page
  msg({ type: 'edge', direction: 'prev' });
  await waitFor(() => expect(hostApi.mounts).toBe(3));
  msg({ type: 'ready' });
  expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goTo', page: 1e9 });
  // to the end of the book
  msg({ type: 'page', page: 4, count: 5, offsetPct: 100 });
  msg({ type: 'edge', direction: 'next' });
  await waitFor(() => expect(hostApi.mounts).toBe(4));
  msg({ type: 'ready' });
  msg({ type: 'page', page: 2, count: 3, offsetPct: 100 });
  msg({ type: 'edge', direction: 'next' });
  await waitFor(() => expect(hostApi.mounts).toBe(5));
  msg({ type: 'ready' });
  msg({ type: 'page', page: 1, count: 2, offsetPct: 100 });
  msg({ type: 'edge', direction: 'next' });
  msg({ type: 'edge', direction: 'next' });
  expect(onBookEnd).toHaveBeenCalledTimes(1);
  expect(onChapterEnd).toHaveBeenLastCalledWith(2);
});

test('settings persist through the store and are applied live to the host', async () => {
  const { getByTestId, settings } = mount();
  await ready();
  msg({ type: 'tap', zone: 'center' });
  fireEvent.press(getByTestId('reader-settings-button'));
  fireEvent.press(getByTestId('settings-font-up'));
  await waitFor(() => expect(settings.data.get('reader.settings')).toContain('"fontSize":19'));
  fireEvent.press(getByTestId('settings-theme-dark'));
  await waitFor(() => expect(settings.data.get('reader.settings')).toContain('"theme":"dark"'));
  const last = hostApi.sent[hostApi.sent.length - 1] as { cmd: string; vars: string };
  expect(last.cmd).toBe('setSettings');
  expect(last.vars).toContain('--size: 19px');
  expect(last.vars).toContain('--bg: bg-dark');
  expect(getByTestId('reader').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ backgroundColor: 'bg-dark' })]));
});

test('restore: a saved page index is applied on ready; positions are recorded from page messages', async () => {
  const positions = memoryPositions({ chapterIndex: 1, offsetPct: 50, pageIndex: 3 });
  const onPositionChange = jest.fn();
  const { getByTestId } = mount({ onPositionChange }, memorySettings(), positions);
  await ready();
  expect(hostApi.sent).toContainEqual({ cmd: 'goTo', page: 3 });
  msg({ type: 'page', page: 3, count: 6, offsetPct: 60 });
  expect(onPositionChange).toHaveBeenCalledWith({ chapterIndex: 1, offsetPct: 60, pageIndex: 3 });
  fireEvent.press(getByTestId('reader-footer'));
  fireEvent.press(getByTestId('reader-footer'));
  expect(getByTestId('reader-footer-text').props.children).toBe('4 of 6 in chapter');
});

test('restore: a saved word is the place in plain text, before the page and the percentage, and pages record theirs', async () => {
  const positions = memoryPositions({ chapterIndex: 1, offsetPct: 0, pageIndex: 3, word: 1187 });
  const onPositionChange = jest.fn();
  mount({ onPositionChange }, memorySettings(), positions);
  await ready();
  expect(hostApi.sent).toContainEqual({ cmd: 'goToWord', word: 1187 });
  expect(hostApi.sent).not.toContainEqual({ cmd: 'goTo', page: 3 });
  msg({ type: 'page', page: 9, count: 900, offsetPct: 1, word: 1187 });
  expect(onPositionChange).toHaveBeenLastCalledWith({ chapterIndex: 1, offsetPct: 1, pageIndex: 9, word: 1187 });
});

test('the furthest prompt renders when ahead, Go jumps there, and a dismissal is remembered', async () => {
  const settings = memorySettings();
  const furthest = { chapterIndex: 2, offsetPct: 0, pageIndex: null };
  const first = mount({ furthest }, settings);
  await ready();
  msg({ type: 'page', page: 0, count: 5, offsetPct: 0 });
  await waitFor(() => expect(first.getByTestId('furthest-prompt')).toBeTruthy());
  fireEvent.press(first.getByTestId('furthest-dismiss'));
  expect(first.queryByTestId('furthest-prompt')).toBeNull();
  await waitFor(() => expect(settings.data.get('reader.furthest-dismissed.b1')).toBe('[2,0]'));
  first.unmount();

  hostApi.onMessage = null;
  const second = mount({ furthest }, settings);
  await ready();
  msg({ type: 'page', page: 0, count: 5, offsetPct: 0 });
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  expect(second.queryByTestId('furthest-prompt')).toBeNull();
  second.unmount();

  hostApi.onMessage = null;
  const third = mount({ furthest: { chapterIndex: 2, offsetPct: 40, pageIndex: null }, onChapterChange: jest.fn() }, settings);
  await ready();
  msg({ type: 'page', page: 0, count: 5, offsetPct: 0 });
  await waitFor(() => expect(third.getByTestId('furthest-prompt')).toBeTruthy());
  fireEvent.press(third.getByTestId('furthest-go'));
  await waitFor(() => expect(hostApi.mounts).toBe(4));
  msg({ type: 'ready' });
  expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goToPct', pct: 40 });
  expect(third.queryByTestId('reader-topbar')).toBeNull();
  msg({ type: 'tap', zone: 'center' });
  expect(third.getByTestId('reader-back-pill')).toBeTruthy();
});

test('TOC marks back matter after finishChapterIndex and jumps; insert pages show between chapters; locked replaces the host', async () => {
  const insertPages = (i: number) => (i === 0 ? [<Text key="ad" testID="host-page">Host page</Text>] : []);
  const { getByTestId, queryByTestId, rerender } = mount({ insertPages });
  await ready();
  msg({ type: 'tap', zone: 'center' });
  fireEvent.press(getByTestId('reader-toc-button'));
  expect(getByTestId('reader-toc-backmatter')).toBeTruthy();
  const item0 = getByTestId('reader-toc-item-0').props;
  expect(item0['aria-selected'] === true || item0.accessibilityState?.selected === true).toBe(true);
  fireEvent.press(getByTestId('reader-toc-item-1'));
  await waitFor(() => expect(hostApi.mounts).toBe(2));
  msg({ type: 'ready' });
  expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'goToPct', pct: 0 });
  // back to chapter 0 and past its end: the host page appears, then chapter 1
  msg({ type: 'page', page: 0, count: 3, offsetPct: 0 });
  msg({ type: 'edge', direction: 'prev' });
  await waitFor(() => expect(hostApi.mounts).toBe(3));
  msg({ type: 'ready' });
  msg({ type: 'page', page: 2, count: 3, offsetPct: 100 });
  msg({ type: 'edge', direction: 'next' });
  expect(getByTestId('host-page')).toBeTruthy();
  expect(hostApi.mounts).toBe(3);
  fireEvent(getByTestId('reader-insert-page'), 'responderRelease', { nativeEvent: { pageX: 300, pageY: 10, locationX: 300 } });
  await waitFor(() => expect(hostApi.mounts).toBe(4));
  expect(queryByTestId('host-page')).toBeNull();
  rerender(<Reader bookId="b1" document={document} themes={themes} positionStore={memoryPositions()} settingsStore={memorySettings()} hostComponent={FakeHost} renderLocked={() => <Text testID="locked">Locked</Text>} />);
  await settle();
  expect(getByTestId('locked')).toBeTruthy();
  expect(queryByTestId('fake-host')).toBeNull();
});

test('volume keys turn pages only when enabled; the handle exposes goToPct by book percent', async () => {
  const settings = memorySettings({ 'reader.settings': JSON.stringify({ volumeKeysTurnPages: true }) });
  const { ref } = mount({}, settings);
  await ready();
  msg({ type: 'page', page: 1, count: 5, offsetPct: 25 });
  act(() => ref.current!.onVolumeKey('down'));
  expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'next' });
  act(() => ref.current!.onVolumeKey('up'));
  expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'prev' });
  act(() => ref.current!.goToPct(60));
  await waitFor(() => expect(hostApi.mounts).toBe(2));
  msg({ type: 'ready' });
  const last = hostApi.sent[hostApi.sent.length - 1] as { cmd: string; pct: number };
  expect(last.cmd).toBe('goToPct');
  expect(last.pct).toBeGreaterThan(0);
});

test('onSheetChange fires on sheet transitions only, and false on unmount if a sheet was open', async () => {
  const onSheetChange = jest.fn();
  const { getByTestId, unmount } = mount({ onSheetChange });
  await ready();
  expect(onSheetChange).not.toHaveBeenCalled();
  msg({ type: 'tap', zone: 'center' });
  fireEvent.press(getByTestId('reader-settings-button'));
  expect(onSheetChange.mock.calls).toEqual([[true]]);
  msg({ type: 'tap', zone: 'center' }); // closes sheet
  expect(onSheetChange.mock.calls).toEqual([[true], [false]]);
  msg({ type: 'tap', zone: 'center' });
  fireEvent.press(getByTestId('reader-toc-button'));
  expect(onSheetChange.mock.calls).toEqual([[true], [false], [true]]);
  unmount();
  expect(onSheetChange.mock.calls).toEqual([[true], [false], [true], [false]]);
});

test('onSheetChange is not called on unmount when no sheet was open', async () => {
  const onSheetChange = jest.fn();
  const { unmount } = mount({ onSheetChange });
  await ready();
  unmount();
  expect(onSheetChange).not.toHaveBeenCalled();
});

test('a refused position write reaches the host error callback instead of an unhandled rejection',async()=>{
 const refusal=new Error('This position belongs to another edition.');const onPositionError=jest.fn();
 const view=mount({onPositionError,positionStore:{load:async()=>null,save:async()=>{throw refusal}}});
 await ready();msg({type:'page',page:2,count:5,offsetPct:50});view.unmount();
 await waitFor(()=>expect(onPositionError).toHaveBeenCalledWith(refusal));
});

// --- read-along -------------------------------------------------------------------------
test('read-along: a follow target marks its block, changes chapter when the narration does, and clears', async () => {
  const onUserNavigate = jest.fn();
  const { rerender } = mount({ follow: { chapterIndex: 0, block: 1, frac: 0 }, onUserNavigate });
  await ready();
  expect(hostApi.sent).toContainEqual({ cmd: 'follow', block: 1, frac: 0 });
  const props = { bookId: 'b1', document, themes, positionStore: memoryPositions(), settingsStore: memorySettings(), hostComponent: FakeHost, onUserNavigate };
  // the narration moves to the next chapter: the reader follows it there
  rerender(<Reader {...props} follow={{ chapterIndex: 1, block: 0, frac: 0.2 }} />);
  await waitFor(() => expect(hostApi.mounts).toBe(2));
  msg({ type: 'ready' });
  expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'follow', block: 0, frac: 0.2 });
  // the follow's own page turn is not the reader's
  msg({ type: 'page', page: 1, count: 3, offsetPct: 50 });
  expect(onUserNavigate).not.toHaveBeenCalled();
  // a swipe is
  msg({ type: 'page', page: 2, count: 3, offsetPct: 100, user: true });
  expect(onUserNavigate).toHaveBeenCalledTimes(1);
  rerender(<Reader {...props} follow={null} />);
  await settle();
  expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'follow', block: null });
});

test('read-along: within one block only page-sized progress steps are sent, not every clock tick', async () => {
  const props = { bookId: 'b1', document, themes, positionStore: memoryPositions(), settingsStore: memorySettings(), hostComponent: FakeHost };
  const { rerender } = mount({ follow: { chapterIndex: 0, block: 0, frac: 0 } });
  await ready();
  const before = hostApi.sent.filter((c) => (c as { cmd: string }).cmd === 'follow').length;
  for (const frac of [0.01, 0.02, 0.05, 0.1]) rerender(<Reader {...props} follow={{ chapterIndex: 0, block: 0, frac }} />);
  await settle();
  expect(hostApi.sent.filter((c) => (c as { cmd: string }).cmd === 'follow').length).toBe(before);
  rerender(<Reader {...props} follow={{ chapterIndex: 0, block: 0, frac: 0.6 }} />);
  await settle();
  expect(hostApi.sent[hostApi.sent.length - 1]).toEqual({ cmd: 'follow', block: 0, frac: 0.6 });
});

test('read-along: no follow target sends no follow command (a book without alignment is untouched)', async () => {
  mount();
  await ready();
  msg({ type: 'page', page: 1, count: 3, offsetPct: 50 });
  expect(hostApi.sent.some((c) => (c as { cmd: string }).cmd === 'follow')).toBe(false);
});

test('read-along: turning a page by key or volume reports the reader navigated', async () => {
  const onUserNavigate = jest.fn();
  const { ref } = mount({ onUserNavigate, follow: { chapterIndex: 0, block: 0, frac: 0 } });
  await ready();
  msg({ type: 'key', key: 'ArrowRight' });
  expect(onUserNavigate).toHaveBeenCalledTimes(1);
  act(() => ref.current?.goToChapter(1));
  expect(onUserNavigate).toHaveBeenCalledTimes(2);
});

test('read-along: the furthest-position prompt stays hidden while following', async () => {
  const furthest = { chapterIndex: 1, offsetPct: 50, pageIndex: null };
  const { queryByText, rerender } = mount({ furthest, follow: { chapterIndex: 0, block: 0, frac: 0 } });
  await ready();
  await settle();
  expect(queryByText(/further along/i)).toBeNull();
  rerender(<Reader bookId="b1" document={document} themes={themes} positionStore={memoryPositions()} settingsStore={memorySettings()} hostComponent={FakeHost} furthest={furthest} follow={null} />);
  await waitFor(() => expect(queryByText(/further along/i)).not.toBeNull());
});

// --- continuous Bible navigation, Chunk 9: end-of-chapter / end-of-document slots and the host's time left --------------
test('end slots: "Next" on a chapter\'s last page, "Continue" on the document\'s last page, in a band kept free of text', async () => {
  const { getByTestId, queryByTestId, getByText } = mount({
    insets: { top: 0, bottom: 20 },
    renderChapterEnd: (i) => <Text>{`Next: chapter ${i + 2}`}</Text>,
    renderDocumentEnd: () => <Text>Continue to the next book</Text>,
  });
  await ready();
  // The page always stops above the band (footer 28 + band 56 + inset 20), so pagination never changes.
  expect(getByTestId('reader-host-slot').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ bottom: 20 + 28 + 56 })]));
  msg({ type: 'page', page: 0, count: 3, offsetPct: 0 });
  expect(queryByTestId('reader-end-action')).toBeNull();
  msg({ type: 'page', page: 2, count: 3, offsetPct: 100 });
  expect(getByText('Next: chapter 2')).toBeTruthy();
  const band = getByTestId('reader-end-action');
  expect(band.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ bottom: 20 + 28, height: 56 })]));
  // paging on past the end continues into the next chapter of the same document
  msg({ type: 'edge', direction: 'next' });
  await settle();
  msg({ type: 'ready' });
  msg({ type: 'page', page: 0, count: 2, offsetPct: 0 });
  expect(queryByTestId('reader-end-action')).toBeNull();
  expect(hostApi.html).toContain('beta');
  msg({ type: 'edge', direction: 'next' });
  await settle();
  msg({ type: 'ready' });
  msg({ type: 'page', page: 0, count: 1, offsetPct: 100 });
  expect(getByText('Continue to the next book')).toBeTruthy();
  expect(queryByTestId('reader-end-action')).toBeTruthy();
});

test('without end slots the page and footer are as before; the host\'s time left replaces the reader\'s own book estimate', async () => {
  const { getByTestId, queryByTestId } = mount({ insets: { top: 0, bottom: 20 }, timeLeftLabel: '29 min left in Genesis' });
  await ready();
  expect(getByTestId('reader-host-slot').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ bottom: 20 + 28 })]));
  msg({ type: 'page', page: 0, count: 1, offsetPct: 100 });
  expect(queryByTestId('reader-end-action')).toBeNull();
  expect(getByTestId('reader-footer-text').props.children).toBe('29 min left in Genesis');
});
