import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Theme } from '@libraryofages/kit-core';
import { usePlayerOptional } from '../PlayerProvider';
import { displayTimes } from '../clip';
import { Artwork } from './Artwork';
import { PauseGlyph, PlayGlyph, SkipSecondsGlyph } from './Glyphs';
import { PlayerNotice } from './PlayerNotice';
import { AUDIO_START_ERROR } from '../nowPlaying';

/**
 * The strip above the tab bar (Audible style): artwork, chapter and book, back 15, play/pause; tap to expand.
 * `listeningControls` (the reader, where the player shares the screen with the page) adds speed and a
 * Chapters button that opens the full player on its chapter list. `showSkipForward` adds the forward skip
 * (the provider's `skipForwardSeconds`, default 30) after play/pause; absent, the strip is as before. `showChapters={false}`
 * drops the Chapters button (a host whose own table of contents replaces the chapter list).
 */
export function MiniPlayer({ theme, listeningControls = false, showSkipForward = false, showChapters = true, browser = false }: { /** On a website: the button's name says what is playing. */ browser?: boolean; theme: Theme; listeningControls?: boolean; showSkipForward?: boolean; showChapters?: boolean }) {
  const p = usePlayerOptional();
  if (!p || !p.playlist || !p.loaded || p.expanded) return null;
  const c = theme.colors;
  const track = p.playlist.tracks[p.index];
  const shown = displayTimes(track, p.positionSeconds, p.durationSeconds); // a clipped track's progress is inside its clip
  const pct = shown.duration > 0 ? Math.min(100, (shown.position / shown.duration) * 100) : 0;
  const remaining = p.ui.remainingLabel;
  // A host display title is shown whole; the playlist title is not joined to it.
  const sub = track?.displayTitle ? remaining : remaining ? `${p.playlist.title} · ${remaining}` : p.playlist.title;
  return (
    <View style={[styles.bar, { backgroundColor: c.surface, borderTopColor: c.border }]} testID="mini-player">
      <PlayerNotice notice={p.ui.notice} testID="mini-notice" />
      <View style={[styles.progress, { backgroundColor: c.border }]}><View style={[styles.fill, { width: `${pct}%`, backgroundColor: c.accent }]} /></View>
      {p.error === AUDIO_START_ERROR ? (
        <Pressable onPress={() => { p.markManualControl(); p.retry(); }} testID="mini-error" accessibilityRole="button" accessibilityLabel={p.error} accessibilityLiveRegion="polite" style={styles.error}>
          <Text style={[styles.errorText, { color: c.accent }]}>{p.error}</Text>
        </Pressable>
      ) : null}
      <View style={styles.row}>
        <Pressable onPress={() => { p.markManualControl(); p.setExpanded(true); }} testID="mini-expand" accessibilityRole="button" accessibilityLabel={browser ? `Open player: ${[track?.displayTitle ?? track?.title, sub].filter(Boolean).join(', ')}` : 'Open player'} style={styles.expand}>
          <Artwork uri={track?.artworkUrl} fallbackUri={track?.artworkFallbackUrl} hostFallbackUri={p.ui.artworkFallbackUrl} style={styles.art} backgroundColor={c.border} testID="mini-artwork" />
          <View style={styles.titles}>
            <Text numberOfLines={1} style={[styles.title, { color: c.text }]} testID="mini-title">{track?.displayTitle ?? track?.title ?? ''}</Text>
            {sub ? <Text numberOfLines={1} style={[styles.sub, { color: c.muted }]} testID="mini-sub">{sub}</Text> : null}
          </View>
        </Pressable>
        {listeningControls ? (
          <>
            <Pressable onPress={() => { p.markManualControl(); p.cycleRate(); }} testID="mini-speed" accessibilityRole="button" accessibilityLabel={`Speed ${p.rate}×`} style={[styles.chip, { borderColor: c.border }]}><Text style={[styles.chipText, { color: c.text }]}>{p.rate}×</Text></Pressable>
            {showChapters ? <Pressable onPress={() => { p.markManualControl(); p.setExpanded(true, 'chapters'); }} testID="mini-chapters" accessibilityRole="button" style={[styles.chip, { borderColor: c.border }]}><Text style={[styles.chipText, { color: c.text }]}>Chapters</Text></Pressable> : null}
          </>
        ) : null}
        <Pressable onPress={() => { p.markManualControl(); p.jump(-p.ui.skipBackSeconds); }} testID="mini-back15" accessibilityRole="button" accessibilityLabel={`Back ${p.ui.skipBackSeconds} seconds`} style={styles.button}>
          <SkipSecondsGlyph size={28} color={c.text} seconds={p.ui.skipBackSeconds} direction="back" />
        </Pressable>
        <Pressable onPress={() => { p.markManualControl(); p.toggle(); }} testID="mini-toggle" accessibilityRole="button" accessibilityLabel={p.playing ? 'Pause' : 'Play'} style={[styles.play, { backgroundColor: c.accent }]}>
          {p.playing ? <PauseGlyph size={16} color={c.background} /> : <PlayGlyph size={16} color={c.background} />}
        </Pressable>
        {showSkipForward ? (
          <Pressable onPress={() => { p.markManualControl(); p.jump(p.ui.skipForwardSeconds); }} testID="mini-fwd" accessibilityRole="button" accessibilityLabel={`Forward ${p.ui.skipForwardSeconds} seconds`} style={styles.button}>
            <SkipSecondsGlyph size={28} color={c.text} seconds={p.ui.skipForwardSeconds} direction="forward" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: StyleSheet.hairlineWidth },
  progress: { height: 2 },
  error: { paddingHorizontal: 12, paddingTop: 8 },
  errorText: { fontSize: 13, fontWeight: '600' },
  fill: { height: 2 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 10, height: 60, gap: 6 },
  expand: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, height: '100%' },
  art: { width: 40, height: 40, borderRadius: 6 },
  titles: { flex: 1 },
  title: { fontSize: 14, fontWeight: '600' },
  sub: { fontSize: 12, marginTop: 2 },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chip: { paddingHorizontal: 10, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 13, fontWeight: '600' },
  play: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
