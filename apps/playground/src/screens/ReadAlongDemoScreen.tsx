import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { fromEcTimings, wordCount, type BookDocument, type Playlist } from '@libraryofages/kit-core';
import { MINI_PLAYER_HEIGHT, usePlaybackClock, usePlayer } from '@libraryofages/player';
import { Reader } from '@libraryofages/reader';
import type { RootStackParamList } from '../navigation';
import { makePositionStore, makeSettingsStore } from '../stores';
import { READER_THEMES } from '../themes';

// Real EC data, pulled read-only (kit-core fixtures): Brenton's Genesis 1 and its narration's word timings.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const CHAPTER = require('../../../../packages/kit-core/fixtures/timing/ec-v1-brenton-ch1-chapter.json').data as { chapter_label: string; verses: Array<{ anchor: string; text: string }> };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const TIMINGS = require('../../../../packages/kit-core/fixtures/timing/ec-v1-brenton-ch1-timings.json');

const BOOK_ID = 'ec-genesis-read-along';
/** The narration is served beside the web export (`ec-genesis-1.mp3`, copied in by the e2e script; never committed). */
function audioUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const q = new URLSearchParams(window.location.search).get('audio');
    return q || `${window.location.origin}/ec-genesis-1.mp3`;
  }
  return 'https://example.invalid/ec-genesis-1.mp3';
}

type Props = NativeStackScreenProps<RootStackParamList, 'ReadAlongDemo'>;

/** Read-along demo: EC Genesis 1 in the paged reader, word timing, the kit player's clock. The reader follows by itself. */
export function ReadAlongDemoScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const p = usePlayer();
  const clock = usePlaybackClock();
  const settingsStore = useMemo(() => makeSettingsStore('read-along'), []);
  const positionStore = useMemo(() => makePositionStore('read-along'), []);
  const [page, setPage] = useState('-');

  const doc = useMemo<BookDocument>(() => ({ title: 'Genesis', finishChapterIndex: null, chapters: [
    { index: 0, title: CHAPTER.chapter_label, markdown: [`### ${CHAPTER.chapter_label}`, ...CHAPTER.verses.map((v) => v.text)].join('\n\n'), wordCount: wordCount(CHAPTER.verses.map((v) => v.text).join(' ')) },
  ] }), []);
  // The block paths the reader's blocks carry: the chapter heading, then each verse's anchor.
  const blockPaths = useMemo(() => [['1', ...CHAPTER.verses.map((v) => v.anchor)]], []);
  const timing = useMemo(() => fromEcTimings(TIMINGS), []);
  const playlist = useMemo<Playlist>(() => ({ id: 'ec-genesis', title: 'Genesis', finishTrackIndex: null, tracks: [
    { id: 'gen-1', index: 0, title: 'Genesis 1', source: { kind: 'url', url: audioUrl() }, durationSeconds: 234.528, backMatter: false },
  ] }), []);
  useEffect(() => { if (!p.loaded || p.playlist?.id !== playlist.id) void p.load(playlist, { trackIndex: 0, positionSeconds: 0 }); }, [p.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const onThisPlaylist = clock && clock.playlistId === playlist.id && clock.trackIndex === 0 ? clock : null;
  return (
    <View style={[styles.container, { paddingTop: insets.top }]} testID="read-along-demo">
      <View style={styles.demoBar}>
        <Pressable onPress={() => navigation.goBack()} testID="demo-exit" accessibilityRole="button"><Text style={styles.demoText}>Exit</Text></Pressable>
        <Pressable onPress={() => p.toggle()} testID="demo-play" accessibilityRole="button"><Text style={styles.demoText}>{p.playing ? 'Pause' : 'Play'}</Text></Pressable>
        <Pressable onPress={() => p.setRate(2)} testID="demo-rate-2x" accessibilityRole="button"><Text style={styles.demoText}>2x</Text></Pressable>
        <Text style={styles.demoText} testID="demo-clock">{clock ? clock.positionSeconds.toFixed(1) : '-'}s</Text>
        <Text style={styles.demoText} testID="demo-page">{page}</Text>
      </View>
      <View style={styles.reader}>
        <Reader
          bookId={BOOK_ID}
          document={doc}
          themes={READER_THEMES}
          positionStore={positionStore}
          settingsStore={settingsStore}
          title="Genesis"
          insets={{ top: 0, bottom: p.loaded ? MINI_PLAYER_HEIGHT : 0 }}
          onPositionChange={(pos) => setPage(String(pos.pageIndex ?? '-'))}
          readAlong={{ timing, clock: onThisPlaylist, blockPaths }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#111' },
  demoBar: { height: 36, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, backgroundColor: '#111' },
  demoText: { color: '#ddd', fontSize: 12 },
  reader: { flex: 1 },
});
