import { createRef, useEffect } from 'react';
import { AppState, StyleSheet, Text } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { chapterFromBlocks, type Annotation, type BookDocument, type PositionStore } from '@libraryofages/kit-core';
import { Reader } from '../Reader';
import { buildReaderDocument, type HostCommand, type HostMessage } from '../document';
import type { PageHostHandle, PageHostProps } from '../host/types';
import { DEFAULT_SETTINGS } from '../useReaderSettings';
import type { ReaderHandle, ReaderThemes, SettingsStore } from '../types';

/**
 * The reader on a website (`browser`): everything a tap in the middle of the page opens on a phone is also reachable with a
 * keyboard and a screen reader, and the line length stays readable on a wide window. Without the prop nothing changes.
 */
const doc: BookDocument = { title: 'Genesis', finishChapterIndex: null, revisionId: 'ec:2', chapters: [
  chapterFromBlocks(0, 'Chapter 1', [{ markdown: '### Chapter 1', path: '1' }, { markdown: 'In the beginning God made the heaven.', path: '1:1', verse: true }]),
  chapterFromBlocks(1, 'Chapter 2', [{ markdown: '### Chapter 2', path: '2' }, { markdown: 'And the heavens were finished.', path: '2:1', verse: true }]),
] };
const note = { id: 'n1', title: 'The two creations', body: 'A note.', quote: null, category: 'annotation', anchor: { editionRevisionId: 'ec:2', path: '1:1' },
  words: { start: 0, end: 2 }, access: { state: 'free', offerKey: null, label: null }, links: [], audioUrl: null } as unknown as Annotation;

const hostApi: { onMessage: ((m: HostMessage) => void) | null; sent: HostCommand[]; props: PageHostProps | null } = { onMessage: null, sent: [], props: null };
function FakeHost(props: PageHostProps) {
  const { onMessage, hostRef } = props;
  hostApi.onMessage = onMessage;
  hostApi.props = props;
  useEffect(() => {
    const handle: PageHostHandle = { send: (cmd) => { hostApi.sent.push(cmd as HostCommand); } };
    hostRef?.(handle);
    return () => { hostRef?.(null); };
  }, [hostRef]);
  return <Text testID="fake-host">host</Text>;
}
const settingsStore: SettingsStore = { get: async () => null, set: async () => {} };
const positionStore: PositionStore = { load: async () => null, save: async () => {} };
const theme = (name: string) => ({ name, colors: { background: 'b', text: 't', muted: 'm', accent: 'a', surface: 's', border: 'r' }, fonts: { serif: 'serif', sans: 'sans' } });
const themes: ReaderThemes = { light: theme('light'), sepia: theme('sepia'), dark: theme('dark') };
const msg = (m: HostMessage) => act(() => { hostApi.onMessage?.(m); });
const at = (page: number, count: number) => msg({ type: 'page', page, count, offsetPct: 0, anchor: '1:1' });

async function open(extra: Record<string, unknown> = {}) {
  const ref = createRef<ReaderHandle>();
  const view = render(<Reader ref={ref} bookId="b" document={doc} themes={themes} positionStore={positionStore} settingsStore={settingsStore}
    hostComponent={FakeHost} browser {...extra} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' });
  return { ...view, ref };
}
beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.props = null; });

test('Previous and Next turn the pages and cross chapters, and are off at the ends of the book', async () => {
  const v = await open();
  at(0, 2);
  expect(v.getByLabelText('Previous page').props.accessibilityState.disabled).toBe(true);
  fireEvent.press(v.getByLabelText('Next page'));
  expect(hostApi.sent).toContainEqual({ cmd: 'next' });
  at(1, 2);
  fireEvent.press(v.getByLabelText('Next page'));
  await act(async () => { await Promise.resolve(); });
  expect(hostApi.props!.html).toContain('data-anchor="2:1"');
  msg({ type: 'ready' });
  at(0, 1);
  expect(v.getByLabelText('Next page').props.accessibilityState.disabled).toBe(true);
  expect(v.getByLabelText('Previous page').props.accessibilityState.disabled).toBe(false);
});

test('at the start of a document Previous opens what the host says comes before it, once the page is in place', async () => {
  const openBefore = jest.fn();
  const v = await open({ beforeStart: { label: 'Previous: Exodus 40', open: openBefore } });
  at(1, 2);
  fireEvent.press(v.getByLabelText('Previous page'));
  expect(hostApi.sent).toContainEqual({ cmd: 'prev' });
  expect(openBefore).not.toHaveBeenCalled();
  at(0, 2);
  const button = v.getByLabelText('Previous: Exodus 40');
  expect(button.props.accessibilityState.disabled).toBe(false);
  fireEvent.press(button);
  expect(openBefore).toHaveBeenCalledTimes(1);
});

test('the text keeps a comfortable width on a wide window', async () => {
  const v = await open();
  const slot = StyleSheet.flatten(v.getByTestId('reader-text-column').props.style);
  expect(slot).toMatchObject({ maxWidth: 672, alignSelf: 'center', width: '100%' });
});

test('a newer place elsewhere is never offered over the text while the narration plays', async () => {
  const sync = { positionStore: () => ({ load: async () => null, save: async () => {} }), placeFromElsewhere: async () => ({ chapterIndex: 1, pageIndex: 0, offsetPct: 0 }),
    placeSeen: jest.fn(), opensOwnPlace: () => false, subscribe: () => () => {}, flush: async () => {}, get: async () => null } as never;
  const reader = (follow: unknown) => <Reader bookId="b" document={doc} themes={themes} progressSync={sync} settingsStore={settingsStore} hostComponent={FakeHost}
    browser saveOnOpen={false} initialAnchor="1:1" follow={follow as never} />;
  const v = render(reader({ chapterIndex: 0, blockIndex: 0 }));
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  expect(v.queryByTestId('furthest-prompt')).toBeNull();
  v.rerender(reader(null));
  await waitFor(() => expect(v.getByText('You reached chapter 2 on another device. Go there?')).toBeTruthy());
  expect(v.getByRole('button', { name: 'Go to chapter 2' })).toBeTruthy();
  // A new layout and narration are no answer; going on with the page's own Next is.
  at(0, 9);
  v.rerender(reader({ chapterIndex: 0, blockIndex: 0 }));
  v.rerender(reader(null));
  expect((sync as { placeSeen: jest.Mock }).placeSeen).not.toHaveBeenCalled();
  fireEvent.press(v.getByLabelText('Next page'));
  expect((sync as { placeSeen: jest.Mock }).placeSeen).toHaveBeenCalledWith('b');
  expect(v.queryByTestId('furthest-prompt')).toBeNull(); // answered: it leaves the page
});

test('the page put aside with the question open: coming back, they are where they were and it still stands', async () => {
  const listeners: Array<(s: string) => void> = [];
  const real = AppState.addEventListener;
  AppState.addEventListener = ((_: string, fn: (s: string) => void) => { listeners.push(fn); return { remove() {} }; }) as never;
  let tell: (r: unknown[]) => void = () => {};
  const there = { chapterIndex: 1, pageIndex: 0, offsetPct: 0 };
  const sync = { positionStore: () => ({ load: async () => null, save: async () => {} }), placeFromElsewhere: async () => there, placeSeen: jest.fn(), opensOwnPlace: () => false,
    subscribe: (l: typeof tell) => { tell = l; return () => {}; }, flush: async () => {}, get: async () => null };
  const v = render(<Reader bookId="b" document={doc} themes={themes} progressSync={sync as never} settingsStore={settingsStore} hostComponent={FakeHost} browser saveOnOpen={false} />);
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' }); at(0, 5);
  msg({ type: 'page', page: 1, count: 5, offsetPct: 20, anchor: '1:1', user: true });
  await act(async () => { tell([{ kind: 'reading', key: 'b', value: there, updatedAt: 5 }]); });
  await waitFor(() => expect(v.getByTestId('furthest-prompt')).toBeTruthy());
  act(() => listeners.forEach((fn) => fn('background')));
  await act(async () => { tell([{ kind: 'reading', key: 'b', value: { ...there, offsetPct: 30 }, updatedAt: 9 }]); });
  expect(hostApi.props!.html).toContain('data-anchor="1:1"');
  expect(v.getByTestId('furthest-prompt')).toBeTruthy();
  expect(sync.placeSeen).not.toHaveBeenCalled();
  AppState.addEventListener = real;
});

test('Continue opened this browser’s newer place: an older one from another device that answers late is still offered', async () => {
  let tell: (r: unknown[]) => void = () => {};
  const there = { chapterIndex: 1, pageIndex: 0, offsetPct: 0 };
  let late = false;
  const sync = { positionStore: () => ({ load: async () => null, save: async () => {} }), placeFromElsewhere: async () => (late ? there : null), placeSeen: jest.fn(), opensOwnPlace: () => false,
    subscribe: (l: typeof tell) => { tell = l; return () => {}; }, flush: async () => {}, get: async () => null };
  const v = render(<Reader bookId="b" document={doc} themes={themes} progressSync={sync as never} settingsStore={settingsStore} hostComponent={FakeHost} browser saveOnOpen={false}
    initialAnchor="1:1" initialAnchorFrom={{ from: 'restored', at: 100 }} />);
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' }); at(0, 5);
  late = true;
  await act(async () => { tell([{ kind: 'reading', key: 'b', value: there, updatedAt: 50 }]); });
  msg({ type: 'page', page: 1, count: 5, offsetPct: 20, anchor: '1:1', user: true });
  await waitFor(() => expect(v.getByTestId('furthest-prompt')).toBeTruthy());
});

test('a place this text does not have is told, with only Stay here', async () => {
  const far = { chapterIndex: 7, pageIndex: 0, offsetPct: 5 };
  const seen = jest.fn();
  const sync = { positionStore: () => ({ load: async () => far, save: async () => {} }), placeFromElsewhere: async () => far, placeSeen: seen, opensOwnPlace: () => false,
    subscribe: () => () => {}, flush: async () => {}, get: async () => null } as never;
  const v = render(<Reader bookId="b" document={doc} themes={themes} progressSync={sync} settingsStore={settingsStore} hostComponent={FakeHost} browser saveOnOpen={false} />);
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' }); at(0, 5);
  expect(seen).not.toHaveBeenCalled();
  fireEvent.press(v.getByLabelText('Next page'));
  at(1, 5);
  await waitFor(() => expect(v.getByText('You read this on another device more recently.')).toBeTruthy());
  expect(v.queryByTestId('furthest-go')).toBeNull();
  fireEvent.press(v.getByTestId('furthest-dismiss'));
  expect(seen).toHaveBeenCalledWith('b');
});

test('narration that goes on with the page put aside keeps saving its place', async () => {
  const listeners: Array<(s: string) => void> = [];
  const real = AppState.addEventListener;
  AppState.addEventListener = ((_: string, fn: (s: string) => void) => { listeners.push(fn); return { remove() {} }; }) as never;
  const save = jest.fn(async () => {});
  const v = await open({ positionStore: { load: async () => null, save }, saveOnOpen: false, follow: { chapterIndex: 0, blockIndex: 0 } });
  at(1, 5);
  act(() => listeners.forEach((fn) => fn('background')));
  at(3, 5);
  v.unmount();
  expect(save).toHaveBeenLastCalledWith('b', expect.objectContaining({ pageIndex: 3 }));
  AppState.addEventListener = real;
});

test('a guest’s last page is kept when the page goes away at once', async () => {
  const listeners: Array<(s: string) => void> = [];
  const real = AppState.addEventListener;
  AppState.addEventListener = ((_: string, fn: (s: string) => void) => { listeners.push(fn); return { remove() {} }; }) as never;
  const save = jest.fn(async () => {});
  await open({ positionStore: { load: async () => null, save }, saveOnOpen: false });
  at(0, 3);
  msg({ type: 'page', page: 2, count: 3, offsetPct: 66, anchor: '1:1', user: true });
  expect(save).not.toHaveBeenCalled();
  act(() => listeners.forEach((fn) => fn('background')));
  expect(save).toHaveBeenCalledWith('b', expect.objectContaining({ pageIndex: 2 }));
  AppState.addEventListener = real;
});

test('a place from another edition of the text opens by how far in it was, not by a page number', async () => {
  await open({ positionStore: { load: async () => ({ chapterIndex: 1, offsetPct: 40, pageIndex: 9, anchor: { editionRevisionId: 'old', path: 'p3' } }), save: async () => {} } });
  expect(hostApi.sent).toContainEqual({ cmd: 'goToPct', pct: 40 });
  expect(hostApi.sent).not.toContainEqual(expect.objectContaining({ cmd: 'goTo' }));
});

test('the page names itself: language, title and a named frame', async () => {
  await open();
  expect(hostApi.props!.title).toBe('Genesis, Chapter 1');
  expect(hostApi.props!.html).toContain('<html lang="en">');
  expect(hostApi.props!.html).toContain('<title>Genesis, Chapter 1</title>');
  expect(hostApi.props!.html).not.toContain('user-scalable=no');
});

test('a note button says which note it opens', async () => {
  await open({ annotations: [note] });
  expect(hostApi.sent).toContainEqual({ cmd: 'marks', marks: [expect.objectContaining({ id: 'n1', label: 'Open annotation: The two creations' })] });
});

test('contents, settings and notes are named panels with a Close button', async () => {
  const v = await open({ annotations: [note] });
  at(0, 2);
  act(() => { v.ref.current!.toggleChrome(); });
  fireEvent.press(v.getByTestId('reader-toc-button'));
  expect(v.getByTestId('reader-toc-dialog').props).toMatchObject({ role: 'dialog', 'aria-modal': true, 'aria-label': 'Contents' });
  fireEvent.press(v.getByTestId('reader-toc-close'));
  expect(v.queryByTestId('reader-toc')).toBeNull();
  fireEvent.press(v.getByTestId('reader-settings-button'));
  expect(v.getByTestId('reader-settings-dialog').props['aria-label']).toBe('Text settings');
  for (const name of ['Smaller text', 'Larger text', 'Less brightness', 'More brightness']) expect(v.getByLabelText(name)).toBeTruthy();
  expect(v.queryByTestId('settings-volume-keys')).toBeNull();
  fireEvent.press(v.getByTestId('reader-settings-close'));
  act(() => { v.ref.current!.openAnnotation('n1'); });
  expect(v.getByTestId('reader-note-dialog').props['aria-label']).toBe('The two creations');
});

test('the place slider works with the arrow keys', async () => {
  const v = await open();
  at(0, 2);
  act(() => { v.ref.current!.toggleChrome(); });
  const slider = v.getByTestId('reader-goto-track');
  expect(slider.props).toMatchObject({ role: 'slider', 'aria-label': 'Place in the book', tabIndex: 0, 'aria-valuemin': 0, 'aria-valuemax': 100 });
  const key = (name: string) => ({ key: name, preventDefault: jest.fn(), stopPropagation: jest.fn() });
  const end = key('End');
  fireEvent(slider, 'keyDown', end);
  await act(async () => { await Promise.resolve(); });
  expect(end.stopPropagation).toHaveBeenCalled(); // else the same key would also turn the page
  expect(hostApi.props!.html).toContain('data-anchor="2:1"');
});

test('a page between chapters lets its button be used, and keeps Previous and Next', async () => {
  const unlock = jest.fn();
  const v = await open({ insertPages: (i: number) => (i === 0 ? [<Text key="u" onPress={unlock}>Unlock</Text>] : []) });
  at(1, 2);
  fireEvent.press(v.getByLabelText('Next page'));
  expect(v.getByTestId('reader-insert-content').props.pointerEvents).toBe('box-none');
  fireEvent.press(v.getByText('Unlock'));
  expect(unlock).toHaveBeenCalled();
  fireEvent.press(v.getByLabelText('Next page'));
  await act(async () => { await Promise.resolve(); });
  expect(hostApi.props!.html).toContain('data-anchor="2:1"');
});

test('a page turned by a button or the slider lets go of the place of the link, so the new page is the one kept', () => {
  const html = buildReaderDocument({ bodyHtml: '<p>x</p>', theme: themes.light, settings: DEFAULT_SETTINGS, engineSource: '' });
  for (const turn of ['engine.next()', 'engine.prev()', 'engine.goToPct(cmd.pct)']) {
    expect(html).toContain(`anchorHold = null; ${turn}`);
  }
});

test('a heading takes at least two lines of its text along, on phones too; plain text is laid out as before', async () => {
  await open({ browser: undefined });
  expect(hostApi.props!.html).toMatch(/#column h2[^}]*break-after: avoid;/);
  expect(hostApi.props!.html).toContain('orphans: 2');
  expect(buildReaderDocument({ bodyHtml: '<h2>x</h2>', theme: themes.light, settings: DEFAULT_SETTINGS, engineSource: '' })).not.toContain('orphans');
});

test('without `browser` the reader and its document are the phone’s', async () => {
  const v = await open({ browser: undefined, annotations: [note] });
  at(0, 2);
  expect(v.queryByLabelText('Next page')).toBeNull();
  expect(v.queryByTestId('reader-text-column')).toBeNull();
  expect(hostApi.props!.title).toBeUndefined();
  expect(hostApi.sent.find((c) => c.cmd === 'marks')).toEqual({ cmd: 'marks', marks: [expect.not.objectContaining({ label: expect.anything() })] });
  act(() => { v.ref.current!.toggleChrome(); });
  expect(v.getByTestId('reader-goto-track').props.role).toBeUndefined();
  fireEvent.press(v.getByTestId('reader-toc-button'));
  expect(v.queryByTestId('reader-toc-close')).toBeNull();
  const html = buildReaderDocument({ bodyHtml: '<p>x</p>', theme: themes.light, settings: DEFAULT_SETTINGS, engineSource: '' });
  expect(html).toContain('<html><head>');
  expect(html).toContain('user-scalable=no');
});
