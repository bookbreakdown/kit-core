import { createRef, useEffect } from 'react';
import { Text } from 'react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { chapterFromBlocks, type Annotation, type BookDocument, type PositionStore } from '@libraryofages/kit-core';
import { Reader } from '../Reader';
import type { HostCommand, HostMessage } from '../document';
import { renderChapterHtml } from '../markdown';
import type { PageHostHandle, PageHostProps } from '../host/types';
import type { ReaderHandle, ReaderThemes, SettingsStore } from '../types';
import { ecAnnotation, ecLock, type EcNote, type EcOffer } from '../../../kit-core/fixtures/annotations/ec-adapter';

const FIX = join(__dirname, '../../../kit-core/fixtures');
const json = (rel: string) => JSON.parse(readFileSync(join(FIX, rel), 'utf8'));
const ec = json('timing/ec-v1-brenton-ch1-chapter.json').data as { chapter_label: string; verses: Array<{ anchor: string; display_number: string; text: string }> };
const ecNotes = json('annotations/ec-v1-brenton-ch1-annotations.json').data.annotations as EcNote[];
const offer = json('annotations/ec-offer-ec-unlock.json').offer as EcOffer;
const REV = 'ec:v1-brenton';
const genesis: BookDocument = { title: 'Genesis', finishChapterIndex: null, revisionId: REV, chapters: [
  chapterFromBlocks(0, ec.chapter_label, [{ markdown: `### ${ec.chapter_label}`, path: '1' }, ...ec.verses.map((v) => ({ markdown: v.text, path: v.anchor, verse: v.display_number }))]),
] };
const free = ecNotes.map((n) => ecAnnotation(n, REV, null));
const lockedSecond = [free[0], ecAnnotation(ecLock(ecNotes[1]), REV, offer)];

const hostApi: { onMessage: ((m: HostMessage) => void) | null; sent: HostCommand[]; mounts: number } = { onMessage: null, sent: [], mounts: 0 };
function FakeHost({ onMessage, hostRef }: PageHostProps) {
  hostApi.onMessage = onMessage;
  useEffect(() => {
    hostApi.mounts += 1;
    const handle: PageHostHandle = { send: (cmd) => { hostApi.sent.push(cmd as HostCommand); } };
    hostRef?.(handle);
    return () => { hostRef?.(null); };
  }, [hostRef]);
  return <Text testID="fake-host">host</Text>;
}
const settingsStore: SettingsStore = { get: async () => null, set: async () => {} };
const positions: PositionStore = { load: async () => null, save: async () => {} };
const theme = (name: string) => ({ name, colors: { background: `bg-${name}`, text: `t-${name}`, muted: `m-${name}`, accent: `a-${name}`, surface: `s-${name}`, border: `b-${name}`, ornament: `o-${name}` }, fonts: { serif: 'serif', sans: 'sans' } });
const themes: ReaderThemes = { light: theme('light'), sepia: theme('sepia'), dark: theme('dark') };
const msg = (m: HostMessage) => act(() => { hostApi.onMessage?.(m); });
const marksSent = () => hostApi.sent.filter((c): c is Extract<HostCommand, { cmd: 'marks' }> => c.cmd === 'marks');
// The host's offer view: the server's offer block, rendered by the host (the reader only gives it the slot).
const renderOffer = (key: string | null) => (key === offer.key ? <Text testID="host-offer">{offer.cta}</Text> : null);

function mount(annotations: Annotation[] | null, extra: Record<string, unknown> = {}) {
  const ref = createRef<ReaderHandle>();
  const props = { bookId: 'genesis', document: genesis, themes, positionStore: positions, settingsStore, hostComponent: FakeHost, renderOffer, ...extra };
  const utils = render(<Reader ref={ref} {...props} annotations={annotations} />);
  return { ...utils, ref, rerenderWith: (a: Annotation[] | null) => utils.rerender(<Reader ref={ref} {...props} annotations={a} />) };
}
async function ready() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  await waitFor(() => expect(hostApi.onMessage).not.toBeNull());
  msg({ type: 'ready' });
}
beforeEach(() => { hostApi.onMessage = null; hostApi.sent = []; hostApi.mounts = 0; });

describe('annotations in the reader: EC Genesis 1, the 2 real notes (chunk 3b.1)', () => {
  test('marks at the anchors: the page is told to mark 1:1 words 0–2 and 1:27 words 4–9, the elements it marks exist', async () => {
    mount(free);
    await ready();
    expect(marksSent()).toEqual([{ cmd: 'marks', marks: [
      { id: '1', path: '1:1', start: 0, end: 2, state: 'free' },
      { id: '2', path: '1:27', start: 4, end: 9, state: 'free' },
    ] }]);
    const html = renderChapterHtml(genesis.chapters[0].markdown);
    expect(html).toContain('<p data-path="1:1" class="mb-4"><sup class="v" data-anchor="1:1">1</sup>In the beginning God made');
    expect(html).toContain('<p data-path="1:27" class="mb-4"><sup class="v" data-anchor="1:27">27</sup>And God made man, according to the image of God');
  });

  test('a tap on a mark opens the note sheet: category, title, quote, body and Listen, which plays through the player', async () => {
    const play = jest.fn();
    const onAnnotationOpen = jest.fn();
    const onSheetChange = jest.fn();
    const ui = mount(free, { annotationAudio: { play, playingId: null }, onAnnotationOpen, onSheetChange });
    await ready();
    expect(ui.queryByTestId('reader-note')).toBeNull();
    msg({ type: 'note', id: '2' });
    expect(ui.getByTestId('reader-note-2')).toBeTruthy();
    expect(ui.getByText('Annotation')).toBeTruthy();
    expect(ui.getByText('key concepts')).toBeTruthy();
    expect(ui.getByText(ecNotes[1].title)).toBeTruthy();
    expect(ui.getByTestId('reader-note-quote').props.children).toBe('“according to the image of God”');
    expect(ui.getByTestId('reader-note-body').props.children).toBe(ecNotes[1].text);
    expect(ui.queryByTestId('reader-note-offer')).toBeNull();
    expect(onAnnotationOpen).toHaveBeenCalledWith(expect.objectContaining({ id: '2', audioUrl: ecNotes[1].audio_url }));
    expect(onSheetChange).toHaveBeenLastCalledWith(true);
    fireEvent.press(ui.getByTestId('reader-note-listen'));
    expect(play).toHaveBeenCalledWith(expect.objectContaining({ id: '2', audioUrl: ecNotes[1].audio_url }));
    fireEvent.press(ui.getByTestId('reader-note-close'));
    expect(ui.queryByTestId('reader-note')).toBeNull();
    expect(onSheetChange).toHaveBeenLastCalledWith(false);
  });

  test('a Genesis sample keeps the full note and Listen alongside the optional edition link', async () => {
    const sample: Annotation = { ...free[1], access: { state: 'free', offerKey: offer.key } };
    const ui = mount([sample], { annotationAudio: { play: jest.fn(), playingId: null } });
    await ready();
    msg({ type: 'note', id: '2' });
    expect(ui.getByTestId('reader-note-body').props.children).toBe(ecNotes[1].text);
    expect(ui.getByTestId('reader-note-listen')).toBeTruthy();
    expect(ui.getByTestId('host-offer')).toBeTruthy();
    ui.rerenderWith(free);
    expect(ui.queryByTestId('reader-note-offer')).toBeNull();
    expect(ui.getByTestId('reader-note-body')).toBeTruthy();
  });

  test('the playing note says so (state from the player, not derived)', async () => {
    const ui = mount(free, { annotationAudio: { play: jest.fn(), playingId: '1' } });
    await ready();
    msg({ type: 'note', id: '1' });
    expect(ui.getByTestId('reader-note-listen').props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    expect(ui.getByText('▶ Listening')).toBeTruthy();
  });

  test('locked renders the offer slot: the server label and the host offer; no body, no Listen; its mark is drawn as locked', async () => {
    const play = jest.fn();
    const ui = mount(lockedSecond, { annotationAudio: { play, playingId: null } });
    await ready();
    expect(marksSent()[0].marks.map((m) => [m.id, m.state])).toEqual([['1', 'free'], ['2', 'locked']]);
    msg({ type: 'note', id: '2' });
    expect(ui.getByTestId('reader-note-locked')).toBeTruthy();
    expect(ui.getByText('Part of the full app')).toBeTruthy();
    expect(ui.getByTestId('reader-note-offer')).toBeTruthy();
    expect(ui.getByTestId('host-offer').props.children).toBe('Unlock for $10');
    expect(ui.queryByTestId('reader-note-body')).toBeNull();
    expect(ui.queryByTestId('reader-note-listen')).toBeNull();
    // A locked row that still carried its body (a server slip, a stale cache) shows none: the access block decides.
    hostApi.sent = [];
    ui.rerenderWith([free[0], { ...free[1], access: { state: 'locked', offerKey: offer.key } }]);
    expect(ui.queryByTestId('reader-note-body')).toBeNull();
  });

  test('preview renders the body the server gave and the offer slot', async () => {
    const ui = mount([free[0], { ...free[1], body: 'The image of God belongs to humanity as male and female together…', access: { state: 'preview', offerKey: offer.key } }]);
    await ready();
    msg({ type: 'note', id: '2' });
    expect(ui.getByTestId('reader-note-preview')).toBeTruthy();
    expect(ui.getByTestId('reader-note-body').props.children).toMatch(/^The image of God belongs/);
    expect(ui.getByTestId('host-offer')).toBeTruthy();
  });

  test('an unlock redraws the marks in place (no page reload) and the open note shows its body', async () => {
    const ui = mount(lockedSecond, { annotationAudio: { play: jest.fn(), playingId: null } });
    await ready();
    msg({ type: 'note', id: '2' });
    expect(ui.getByTestId('reader-note-locked')).toBeTruthy();
    const mounts = hostApi.mounts;
    ui.rerenderWith(free);
    expect(hostApi.mounts).toBe(mounts);
    expect(marksSent().at(-1)!.marks.map((m) => m.state)).toEqual(['free', 'free']);
    expect(ui.getByTestId('reader-note-body').props.children).toBe(ecNotes[1].text);
    expect(ui.getByTestId('reader-note-listen')).toBeTruthy();
  });

  test('notes that do not belong are not drawn and are reported: another revision, an unknown verse', async () => {
    const onAnnotationsDropped = jest.fn();
    mount([...free, { ...free[1], id: 'x', anchor: { editionRevisionId: 'ec:v1-summary', path: '1:27' } }, { ...free[0], id: 'y', anchor: { editionRevisionId: REV, path: '1:40' } }], { onAnnotationsDropped });
    await ready();
    expect(marksSent()[0].marks.map((m) => m.id)).toEqual(['1', '2']);
    expect(onAnnotationsDropped).toHaveBeenCalledWith([{ id: 'x', reason: 'other-revision' }, { id: 'y', reason: 'no-anchor' }]);
  });

  test('openAnnotation(id) opens a placed note; an unknown id does nothing; a text without notes sends no marks', async () => {
    const ui = mount(free);
    await ready();
    let ok = false;
    act(() => { ok = ui.ref.current!.openAnnotation('1'); });
    expect(ok).toBe(true);
    expect(ui.getByText(ecNotes[0].title)).toBeTruthy();
    act(() => { ok = ui.ref.current!.openAnnotation('nope'); });
    expect(ok).toBe(false);
    ui.unmount();
    hostApi.sent = [];
    mount(null);
    await ready();
    expect(marksSent()).toEqual([]);
  });
});
