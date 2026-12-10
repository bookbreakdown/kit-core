import { act, renderAsync, waitFor } from '@testing-library/react-native';
import type { Theme } from '@libraryofages/kit-core';
import { PlayerProvider, usePlayer } from '@libraryofages/player';
import { ContentError, createContentClient } from '../content';
import { ShellContext, type ShellContextValue } from '../context';
import { NativeCanonPlaybackProvider, useNativeCanonPlayback } from '../NativeCanonPlayback';
import { NativeFirstSummaryTip, NativeListeningPreferencesProvider, useNativeListeningPreferences } from '../NativeListeningPreferences';
import { FakeEngine, fixtureRequest, memoryKv } from './helpers';

const theme: Theme = { name: 'paper', colors: { background: '#fff', text: '#111', muted: '#333', accent: '#911',
  surface: '#eee', border: '#aaa' }, fonts: { serif: 'serif', sans: 'sans' } };
const colors = { foreground: theme.colors.text, ...theme.colors };
const path = '/api/v1/content/listening?mode=summary_then_book';
const summary = { workId: 'bk_genesis', editionId: 'ed_v1-summary', kind: 'summary', label: 'Genesis' };
const book = { ...summary, editionId: 'ed_v1-brenton', kind: 'book' };
const nextSummary = { workId: 'bk_exodus', editionId: 'ed_v2-summary', kind: 'summary', label: 'Exodus' };
const nextBook = { ...nextSummary, editionId: 'ed_v2-brenton', kind: 'book' };
const audioPath = ({ workId, editionId }: typeof summary) => `/api/v1/content/works/${workId}/editions/${editionId}/audio`;
const answers = {
  [path]: { items: [summary, book, nextSummary, nextBook] },
  ...Object.fromEntries([summary, book, nextSummary, nextBook].map((item) => [audioPath(item), {
    playlist: { id: item.editionId, title: item.label, tracks: [{ id: item.editionId, title: item.label,
      source: { kind: 'url', url: 'https://recording.invalid/narration.mp3' }, access: { state: 'free' } }] },
  }])),
};

async function mount(kv = memoryKv(), recordings: Record<string, unknown> = answers, appKey = 'ethiopiancanon') {
  const engine = new FakeEngine();
  const asked: string[] = [];
  const shell = { content: createContentClient(fixtureRequest(recordings, asked)), rememberOffers: jest.fn(),
    showOffer: jest.fn(), route: { name: 'home' }, navigate: jest.fn() } as unknown as ShellContextValue;
  const state = {} as { preferences: NonNullable<ReturnType<typeof useNativeListeningPreferences>>;
    canon: NonNullable<ReturnType<typeof useNativeCanonPlayback>>; player: ReturnType<typeof usePlayer> };
  function ReadState() {
    state.preferences = useNativeListeningPreferences()!;
    state.canon = useNativeCanonPlayback()!;
    state.player = usePlayer();
    return <NativeFirstSummaryTip colors={colors} onOpenPreferences={jest.fn()} />;
  }
  const view = await renderAsync(<ShellContext.Provider value={shell}>
    <PlayerProvider theme={theme} engineFactory={() => engine} progressStore={{ load: async () => null, save: async () => {} }}>
      <NativeListeningPreferencesProvider enabled appKey={appKey} kv={kv}>
        <NativeCanonPlaybackProvider enabled><ReadState /></NativeCanonPlaybackProvider>
      </NativeListeningPreferencesProvider>
    </PlayerProvider>
  </ShellContext.Provider>);
  await waitFor(() => expect(state.preferences.loaded).toBe(true));
  const finish = () => act(async () => { engine.st.playing = false; engine.em.emit('ended', { index: 0 }); });
  return { engine, asked, kv, shell, state, view, finish };
}

test('Canon Listen plays the summary by default, then advances only at a recording’s genuine end', async () => {
  const { engine, asked, finish, state, view } = await mount();
  expect(state.preferences.skipSummaries).toBe(false);
  expect(view.queryByTestId('native-first-summary-tip')).toBeNull();
  await act(async () => { await state.canon.start({ workId: summary.workId }); });
  expect(state.canon.current?.editionId).toBe(summary.editionId);
  expect(engine.st.playing).toBe(true);
  expect(await view.findByTestId('native-first-summary-tip')).toBeTruthy();
  await act(async () => { state.player.pause(); });
  expect(asked).toEqual([path, audioPath(summary)]);
  await act(async () => { state.player.play(); });
  await finish();
  await waitFor(() => expect(state.canon.current?.editionId).toBe(book.editionId));
  expect(engine.loads.map((load) => load.ids[0])).toEqual([summary.editionId, book.editionId]);
});

test('a manually played summary leaves the persisted preference set and the queue skips the next summary', async () => {
  const initial = await mount();
  await act(async () => { await initial.state.preferences.setSkipSummaries(true); });
  await initial.view.unmountAsync();
  const { asked, finish, state, view } = await mount(initial.kv);
  expect(state.preferences.skipSummaries).toBe(true);
  await act(async () => { await state.canon.start(summary, { manualEdition: true }); });
  expect(state.canon.current?.editionId).toBe(summary.editionId);
  expect(view.queryByTestId('native-first-summary-tip')).toBeNull();
  await finish();
  await waitFor(() => expect(state.canon.current?.editionId).toBe(book.editionId));
  await finish();
  await waitFor(() => expect(state.canon.current?.editionId).toBe(nextBook.editionId));
  expect(asked).not.toContain(audioPath(nextSummary));
  expect(state.preferences.skipSummaries).toBe(true);
  await view.unmountAsync();
  const separateApp = await mount(initial.kv, answers, 'other-app');
  expect(separateApp.state.preferences.skipSummaries).toBe(false);
});

test('changing the preference during playback leaves that recording playing and applies to a new book choice', async () => {
  const { engine, shell, state } = await mount();
  await act(async () => { await state.canon.start({ workId: summary.workId }, { follow: true }); });
  expect(shell.navigate).toHaveBeenLastCalledWith({ name: 'read', workId: summary.workId, editionId: summary.editionId, at: null }, undefined);
  await act(async () => { await state.preferences.setSkipSummaries(true); });
  expect(engine.st.playing).toBe(true);
  expect(engine.loads.map((load) => load.ids[0])).toEqual([summary.editionId]);
  await act(async () => { await state.canon.start({ workId: nextBook.workId }, { follow: true }); });
  expect(state.canon.current?.editionId).toBe(nextBook.editionId);
  expect(shell.navigate).toHaveBeenLastCalledWith({ name: 'read', workId: nextBook.workId, editionId: nextBook.editionId, at: null }, undefined);
});

test('loading a summary alone does not show the tip and actual playback marks it seen for the next launch', async () => {
  const initial = await mount();
  const recording = await initial.shell.content.audio(summary.workId, summary.editionId);
  await act(async () => { await initial.state.player.load(recording.playlist); });
  expect(initial.view.queryByTestId('native-first-summary-tip')).toBeNull();
  await act(async () => { initial.state.player.play(); });
  expect(await initial.view.findByTestId('native-first-summary-tip')).toBeTruthy();
  await act(async () => { initial.state.preferences.dismissSummaryTip(); });
  await initial.view.unmountAsync();
  const { state, view } = await mount(initial.kv);
  await act(async () => { await state.canon.start({ workId: summary.workId }); });
  expect(view.queryByTestId('native-first-summary-tip')).toBeNull();
});

test('an empty locked selection shows its supplied offer and keeps unrelated recordings out of the player', async () => {
  const locked = { ...answers, [audioPath(book)]: { playlist: { id: book.editionId, tracks: [] },
    offers: { canon: { title: 'Read the canon', body: 'Unlock this book.' } } } };
  const { engine, asked, shell, state } = await mount(memoryKv(), locked);
  await act(async () => { await state.preferences.setSkipSummaries(true); });
  await act(async () => { expect(await state.canon.start({ workId: book.workId })).toBeNull(); });
  expect(shell.showOffer).toHaveBeenCalledWith('canon');
  expect(engine.loads).toEqual([]);
  expect(asked).toEqual([path, audioPath(book)]);
});

test('the server listening plan refuses repeated work and kind pairs before resolving any recordings', async () => {
  const content = createContentClient(fixtureRequest({ [path]: { items: [summary, summary] } }));
  await expect(content.listeningPlan()).rejects.toThrow(ContentError);
});
