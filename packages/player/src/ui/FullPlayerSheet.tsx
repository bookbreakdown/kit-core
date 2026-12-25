import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { formatClock, type Theme } from '@libraryofages/kit-core';
import { usePlayer } from '../PlayerProvider';
import { SPEEDS, type PlayerPanel } from '../types';
import { clipWindow, displayTimes } from '../clip';
import { Artwork } from './Artwork';
import { ChapterList } from './ChapterList';
import { ChevronDownGlyph, CloseGlyph, PauseGlyph, PlayGlyph, SkipGlyph, SkipSecondsGlyph } from './Glyphs';
import { PlayerNotice } from './PlayerNotice';
import { AUDIO_START_ERROR } from '../nowPlaying';

const SLEEP_OPTIONS: Array<{ label: string; value: number | 'end-of-chapter' | null }> = [
  { label: '5 min', value: 5 }, { label: '10 min', value: 10 }, { label: '15 min', value: 15 }, { label: '30 min', value: 30 },
  { label: '45 min', value: 45 }, { label: '60 min', value: 60 }, { label: 'End of chapter', value: 'end-of-chapter' }, { label: 'Off', value: null },
];

function Seek({ theme, browser }: { theme: Theme; browser: boolean }) {
  const p = usePlayer();
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  // A clipped track shows and seeks inside its clip.
  const track = p.playlist?.tracks[p.index];
  const shown = displayTimes(track, p.positionSeconds, p.durationSeconds);
  const start = clipWindow(track, p.durationSeconds).start;
  const pct = drag ?? (shown.duration > 0 ? Math.min(1, shown.position / shown.duration) : 0);
  const at = (e: GestureResponderEvent) => Math.max(0, Math.min(1, e.nativeEvent.locationX / Math.max(1, width)));
  const step = (e: { key: string; preventDefault(): void; stopPropagation(): void }) => {
    const to = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? shown.position + 5 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? shown.position - 5
      : e.key === 'PageUp' ? shown.position + 60 : e.key === 'PageDown' ? shown.position - 60 : e.key === 'Home' ? 0 : e.key === 'End' ? shown.duration : null;
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    p.markManualControl();
    p.seek(start + Math.max(0, Math.min(shown.duration, to)));
  };
  return (
    <View>
      <View
        style={styles.seekHit}
        testID="seek-track"
        {...(browser ? { role: 'slider', 'aria-label': 'Place in the recording', tabIndex: 0, 'aria-valuemin': 0, 'aria-valuemax': Math.round(shown.duration),
          'aria-valuenow': Math.round(shown.position), 'aria-valuetext': `${formatClock(shown.position)} of ${formatClock(shown.duration)}`, onKeyDown: step } as object : {})}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => setDrag(at(e))}
        onResponderMove={(e) => setDrag(at(e))}
        onResponderRelease={(e) => { const f = at(e); setDrag(null); p.markManualControl(); p.seek(start + f * shown.duration); }}
        onResponderTerminate={() => setDrag(null)}
      >
        <View style={[styles.seekTrack, { backgroundColor: theme.colors.border }]} pointerEvents="none"><View style={[styles.seekFill, { width: `${pct * 100}%`, backgroundColor: theme.colors.accent }]} /></View>
        <View style={[styles.thumb, { left: `${pct * 100}%`, backgroundColor: theme.colors.accent }]} pointerEvents="none" />
      </View>
      <View style={styles.times}>
        <Text style={[styles.time, { color: theme.colors.muted }]} testID="time-elapsed">{formatClock(shown.position)}</Text>
        <Text style={[styles.time, { color: theme.colors.muted }]} testID="time-remaining">{p.ui.remainingLabel ?? `-${formatClock(Math.max(0, shown.duration - shown.position))}`}</Text>
      </View>
    </View>
  );
}

/**
 * The full player: artwork, title, seek, back 15 / forward 30, prev/next, speed, sleep timer, chapters, voices.
 * `showChapters={false}` drops the Chapters button (a host whose own table of contents, opened by ☰, replaces it).
 */
export function FullPlayerSheet({ theme, insets, onOpenNavigation, showChapters = true, browser = false }: {
  /** On a website: a seek bar and buttons that a keyboard and a screen reader can use. */
  browser?: boolean;
  theme: Theme; insets?: { top: number; bottom: number }; onOpenNavigation?(): void; showChapters?: boolean;
}) {
  const p = usePlayer();
  const [panel, setPanel] = useState<PlayerPanel | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  // A panel left open (e.g. after a refused chapter) must not survive a collapse.
  useEffect(() => { setPanel(p.expanded ? p.openPanel : null); }, [p.expanded, p.openPanel]);
  if (!p.playlist || !p.expanded) return null;
  const track = p.playlist.tracks[p.index];
  const c = theme.colors;
  const sleepLabel = p.sleepTimer.setting === null ? 'Sleep' : p.sleepTimer.setting === 'end-of-chapter' ? 'End of chapter' : formatClock(Math.max(0, Math.round(((p.sleepTimer.endsAt ?? now) - now) / 1000)));
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.background }]} testID="full-player">
        <View style={[styles.top, { paddingTop: insets?.top ?? 0 }]}>
          <Pressable onPress={() => p.setExpanded(false)} testID="player-collapse" accessibilityRole="button" accessibilityLabel="Minimise player" style={styles.iconButton}><ChevronDownGlyph size={26} color={c.text} /></Pressable>
          {/* A host display title is shown whole, never joined with the playlist title. */}
          <Text numberOfLines={1} style={[styles.book, { color: c.muted }]} testID="player-book">{track?.displayTitle ? '' : p.playlist.title}</Text>
          {onOpenNavigation ? (
            <Pressable onPress={onOpenNavigation} accessibilityRole="button" accessibilityLabel="Open navigation menu" testID="player-navigation" style={styles.iconButton}>
              <Text style={{ color: c.text, fontSize: 24 }}>☰</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => void p.close()} testID="player-close" accessibilityRole="button" accessibilityLabel="Stop and close player" style={styles.iconButton}><CloseGlyph size={20} color={c.text} /></Pressable>
        </View>
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, { paddingBottom: 20 + (insets?.bottom ?? 0) }]}>
        <Artwork uri={track?.artworkUrl} fallbackUri={track?.artworkFallbackUrl} hostFallbackUri={p.ui.artworkFallbackUrl} style={styles.art} backgroundColor={c.surface} testID="player-artwork" />
        <Text numberOfLines={2} style={[styles.title, { color: c.text }]} testID="player-title">{track?.displayTitle ?? track?.title ?? ''}</Text>
        {p.blockedIndex !== null ? <Text style={[styles.blocked, { color: c.accent }]} testID="player-blocked">This chapter is not available</Text> : null}
        {p.error === AUDIO_START_ERROR
          ? <Pressable onPress={() => { p.markManualControl(); p.retry(); }} testID="player-error" accessibilityRole="button" accessibilityLabel={p.error}><Text style={[styles.blocked, { color: c.accent }]}>{p.error}</Text></Pressable>
          : p.error ? <Text style={[styles.blocked, { color: c.accent }]} testID="player-error" accessibilityRole="alert">{p.error}</Text> : null}
        <Seek theme={theme} browser={browser} />
        <View style={styles.controls}>
          <PlayerNotice notice={p.ui.notice} testID="player-notice" />
          <Pressable onPress={() => { p.markManualControl(); p.skipPrev(); }} testID="player-prev" accessibilityRole="button" accessibilityLabel="Previous chapter" style={styles.iconButton}><SkipGlyph size={22} color={c.text} direction="prev" /></Pressable>
          <Pressable onPress={() => { p.markManualControl(); p.jump(-p.ui.skipBackSeconds); }} testID="player-back15" accessibilityRole="button" accessibilityLabel={`Back ${p.ui.skipBackSeconds} seconds`} style={styles.iconButton}><SkipSecondsGlyph size={32} color={c.text} seconds={p.ui.skipBackSeconds} direction="back" /></Pressable>
          <Pressable onPress={() => { p.markManualControl(); p.toggle(); }} testID="player-toggle" accessibilityRole="button" {...(browser ? { accessibilityLabel: p.playing ? 'Pause' : 'Play' } : { accessibilityState: { selected: p.playing } })} style={[styles.play, { backgroundColor: c.accent }]}>{p.playing ? <PauseGlyph size={26} color={c.background} /> : <PlayGlyph size={26} color={c.background} />}</Pressable>
          {/* testID kept from the +15 button for existing hosts and e2e scripts; the amount is `skipForwardSeconds` (default 30). */}
          <Pressable onPress={() => { p.markManualControl(); p.jump(p.ui.skipForwardSeconds); }} testID="player-fwd15" accessibilityRole="button" accessibilityLabel={`Forward ${p.ui.skipForwardSeconds} seconds`} style={styles.iconButton}><SkipSecondsGlyph size={32} color={c.text} seconds={p.ui.skipForwardSeconds} direction="forward" /></Pressable>
          <Pressable onPress={() => { p.markManualControl(); p.skipNext(); }} testID="player-next" accessibilityRole="button" accessibilityLabel="Next chapter" style={styles.iconButton}><SkipGlyph size={22} color={c.text} direction="next" /></Pressable>
        </View>
        <View style={styles.secondary}>
          <Pressable onPress={() => { p.markManualControl(); p.cycleRate(); }} testID="player-speed" accessibilityRole="button" accessibilityLabel={browser ? `Speed ${p.rate}×` : undefined} style={[styles.chip, { borderColor: c.border }]}><Text style={{ color: c.text, fontWeight: '600' }}>{p.rate}×</Text></Pressable>
          <Pressable onPress={() => setPanel(panel === 'sleep' ? null : 'sleep')} testID="player-sleep" accessibilityRole="button" accessibilityLabel={browser ? `Sleep timer: ${p.sleepTimer.setting === null ? 'off' : sleepLabel}` : undefined} style={[styles.chip, { borderColor: c.border }]}><Text style={{ color: p.sleepTimer.setting === null ? c.text : c.accent, fontWeight: '600' }}>{sleepLabel}</Text></Pressable>
          {showChapters ? <Pressable onPress={() => setPanel(panel === 'chapters' ? null : 'chapters')} testID="player-chapters" accessibilityRole="button" style={[styles.chip, { borderColor: c.border }]}><Text style={{ color: c.text, fontWeight: '600' }}>Chapters</Text></Pressable> : null}
          {p.voices.length > 0 ? <Pressable onPress={() => setPanel(panel === 'voices' ? null : 'voices')} testID="player-voices" accessibilityRole="button" style={[styles.chip, { borderColor: c.border }]}><Text style={{ color: c.text, fontWeight: '600' }}>Narrator</Text></Pressable> : null}
        </View>
        {panel === 'sleep' ? (
          <View style={styles.panel} testID="sleep-menu">
            {SLEEP_OPTIONS.map((o) => (
              <Pressable key={o.label} onPress={() => { p.setSleepTimer(o.value); setPanel(null); }} testID={`sleep-${String(o.value)}`} accessibilityRole="button" style={[styles.option, { borderBottomColor: c.border }]}>
                <Text style={{ color: o.value === p.sleepTimer.setting ? c.accent : c.text }}>{o.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {panel === 'chapters' && showChapters ? <ChapterList theme={theme} onPicked={() => setPanel(null)} /> : null}
        {panel === 'voices' ? (
          <View style={styles.panel} testID="voice-menu">
            {p.voices.map((v) => (
              <Pressable key={v.id} onPress={() => { p.markManualControl(); p.switchVoice(v.id); setPanel(null); }} testID={`voice-${v.id}`} accessibilityRole="button" style={[styles.option, { borderBottomColor: c.border }]}><Text style={{ color: c.text }}>{v.label}</Text></Pressable>
            ))}
          </View>
        ) : null}
        {SPEEDS.length ? null : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 16 },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, flexShrink: 0 },
  scroll: { flex: 1 },
  book: { flex: 1, textAlign: 'center', fontSize: 13 },
  art: { width: 220, height: 220, borderRadius: 12, alignSelf: 'center' },
  title: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  blocked: { textAlign: 'center', fontSize: 13 },
  seekHit: { height: 32, justifyContent: 'center' },
  seekTrack: { height: 4, borderRadius: 2, overflow: 'hidden' },
  seekFill: { height: 4 },
  thumb: { position: 'absolute', top: 7, width: 18, height: 18, borderRadius: 9, marginLeft: -9 },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { fontSize: 12 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  play: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  secondary: { flexDirection: 'row', justifyContent: 'center', gap: 8, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, borderWidth: 1 },
  panel: { marginTop: 4 },
  option: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
});
