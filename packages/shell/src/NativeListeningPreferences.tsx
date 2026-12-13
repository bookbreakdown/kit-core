import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import type { KvLike } from '@libraryofages/auth';
import { usePlaybackClock } from '@libraryofages/player';
import { useNavigatorSwitches } from './navigator/switches';
import { useShell } from './context';
import { useContinuousPlayback } from './navigator/ContinuousPlayback';

/** EC's content API uses the published summary edition ID as the playlist ID. */
const SUMMARY_PLAYLIST = /^ed_v[1-9]\d*-summary$/;

export function filterAutomaticSummaryItems<T extends { kind: string }>(items: readonly T[], skipSummaries: boolean): T[] {
  return items.filter((item) => !skipSummaries || item.kind !== 'summary');
}

interface ListeningPreferences {
  loaded: boolean;
  saving: boolean;
  error: string | null;
  skipSummaries: boolean;
  setSkipSummaries(value: boolean): Promise<void>;
  showSummaryTip: boolean;
  dismissSummaryTip(): void;
}

const ListeningPreferencesContext = createContext<ListeningPreferences | null>(null);

export function useNativeListeningPreferences(): ListeningPreferences | null {
  return useContext(ListeningPreferencesContext);
}

export function NativeListeningPreferencesProvider({ appKey, enabled, kv, children }: {
  appKey: string;
  enabled: boolean;
  kv: KvLike;
  children: ReactNode;
}) {
  return enabled
    ? <EnabledListeningPreferences key={appKey} appKey={appKey} kv={kv}>{children}</EnabledListeningPreferences>
    : <>{children}</>;
}

function EnabledListeningPreferences({ appKey, kv, children }: { appKey: string; kv: KvLike; children: ReactNode }) {
  const skipKey = `${appKey}:listening:skip-summaries`;
  const tipKey = `${appKey}:listening:first-summary-tip-seen`;
  const [settings, setSettings] = useState({ loaded: false, skipSummaries: false, tipSeen: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSummaryTip, setShowSummaryTip] = useState(false);
  const pending = useRef(false);
  const tipShown = useRef(false);
  const clock = usePlaybackClock();
  const summaryPlaying = !!clock?.playing && SUMMARY_PLAYLIST.test(clock.playlistId);
  // With the navigator on, its summaries switch is the one writer of the same key; these preferences read and set it.
  const navigator = useNavigatorSwitches();
  const shared = navigator?.switches.some((sw) => sw.id === 'summaries') ? navigator : null;
  const skipSummaries = shared ? shared.state.summaries === true : settings.skipSummaries;
  const loaded = settings.loaded && (!shared || shared.loaded);

  useEffect(() => {
    let live = true;
    void Promise.all([kv.get(skipKey), kv.get(tipKey)]).then(([skip, seen]) => {
      if (live) setSettings({ loaded: true, skipSummaries: skip === '1', tipSeen: seen === '1' });
    }).catch(() => {
      if (live) setError('Could not load listening preferences.');
    });
    return () => { live = false; };
  }, [kv, skipKey, tipKey]);

  useEffect(() => {
    if (!summaryPlaying || !loaded || skipSummaries || settings.tipSeen || pending.current || tipShown.current) return;
    tipShown.current = true;
    setShowSummaryTip(true);
    // Reserve the one-time tip when it appears, including if the app closes before a tap or dismissal.
    void kv.set(tipKey, '1').catch(() => { /* Playback does not depend on acknowledgement storage. */ });
  }, [kv, tipKey, settings, summaryPlaying, saving, loaded, skipSummaries]);

  const setSkipSummaries = async (value: boolean) => {
    if (shared) {
      if (!loaded) return;
      await shared.setSwitch('summaries', value);
      if (value) setShowSummaryTip(false);
      return;
    }
    if (!settings.loaded || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      await kv.set(skipKey, value ? '1' : '0');
      setSettings((saved) => ({ ...saved, skipSummaries: value }));
      if (value) setShowSummaryTip(false);
    } catch {
      setError('Could not save listening preferences. Try again.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return <ListeningPreferencesContext.Provider value={{ loaded, saving, error: error ?? shared?.error ?? null,
    skipSummaries, setSkipSummaries, showSummaryTip, dismissSummaryTip: () => setShowSummaryTip(false) }}>
    {children}
  </ListeningPreferencesContext.Provider>;
}

interface PreferenceColors {
  foreground: string;
  muted: string;
  border: string;
  surface: string;
  accent: string;
}

export function NativeListeningPreferences({ colors }: { colors: PreferenceColors }) {
  const preferences = useNativeListeningPreferences();
  if (!preferences) return null;
  return <View style={[styles.settings, { borderColor: colors.border }]} testID="native-listening-preferences">
    <Text style={[styles.heading, { color: colors.foreground }]} accessibilityRole="header">Listening preferences</Text>
    <View style={styles.option}>
      <View style={styles.explanation}>
        <Text style={[styles.label, { color: colors.foreground }]}>Skip summaries</Text>
        <Text style={[styles.caption, { color: colors.muted }]}>Skip summaries when playback moves to the next item. You can still play one yourself.</Text>
      </View>
      <Switch
        testID="skip-summaries"
        accessibilityLabel="Skip summaries"
        value={preferences.skipSummaries}
        disabled={!preferences.loaded || preferences.saving}
        onValueChange={(value) => { void preferences.setSkipSummaries(value); }}
      />
    </View>
    {preferences.error && <Text accessibilityRole="alert" style={{ color: colors.foreground }}>{preferences.error}</Text>}
  </View>;
}

export function NativeFirstSummaryTip({ colors, onOpenPreferences }: {
  colors: PreferenceColors;
  onOpenPreferences(): void;
}) {
  const preferences = useNativeListeningPreferences();
  if (!preferences?.showSummaryTip) return null;
  return <View
    testID="native-first-summary-tip"
    style={[styles.tip, { borderColor: colors.border, backgroundColor: colors.surface }]}
  >
    <Text accessibilityLiveRegion="polite" style={[styles.tipHeading, { color: colors.foreground }]}>Want to go straight to the books?</Text>
    <Text style={[styles.caption, { color: colors.muted }]}>Turn on Skip summaries in Listening preferences.</Text>
    <View style={styles.tipActions}>
      <Pressable accessibilityRole="button" onPress={() => { preferences.dismissSummaryTip(); onOpenPreferences(); }} style={styles.tipButton}>
        <Text style={{ color: colors.accent, fontWeight: '600' }}>Open preferences</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={preferences.dismissSummaryTip} style={styles.tipButton}>
        <Text style={{ color: colors.muted }}>Dismiss</Text>
      </Pressable>
    </View>
  </View>;
}

/** How long the one-tap tip's confirmation stays. */
export const TIP_CONFIRM_MS = 3000;

/**
 * The first-summary tip with continuous playback (Chunk 9, M11): one tap. The whole tip (or its "Skip summaries" button)
 * turns the summaries switch on, says so, and moves straight on to the book's first chapter. It floats at `bottom`, which
 * the shell sets above the dock and the bottom safe area (the gesture or navigation bar), never behind them.
 */
export function NavigatorSummaryTip({ bottom }: { bottom: number }) {
  const s = useShell();
  const preferences = useNativeListeningPreferences();
  const continuous = useContinuousPlayback();
  const switches = useNavigatorSwitches();
  const [confirm, setConfirm] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const c = s.theme.colors;
  if (!preferences || (!preferences.showSummaryTip && !confirm)) return null;
  const skip = () => {
    const state = { ...(switches?.state ?? {}), summaries: true };
    void preferences.setSkipSummaries(true);
    setConfirm(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setConfirm(false), TIP_CONFIRM_MS);
    void continuous?.next({ state });
  };
  const place = { bottom, backgroundColor: c.surface, borderColor: c.border };
  if (confirm && !preferences.showSummaryTip) {
    return <View testID="navigator-summary-tip-done" pointerEvents="none" style={[styles.floatingTip, place]}>
      <Text accessibilityLiveRegion="polite" style={[styles.label, { color: c.text }]}>Summaries off. Change anytime in the menu</Text>
    </View>;
  }
  return <Pressable testID="navigator-summary-tip" accessibilityRole="button" accessibilityLabel="Skip summaries" onPress={skip}
    style={[styles.floatingTip, styles.tipRow, place]}>
    <View style={styles.explanation}>
      <Text accessibilityLiveRegion="polite" style={[styles.tipHeading, { color: c.text }]}>Want to go straight to the books?</Text>
      <Text style={[styles.caption, { color: c.muted }]}>Each book starts with a short summary.</Text>
    </View>
    <Pressable accessibilityRole="button" onPress={skip} testID="navigator-summary-tip-skip"
      style={[styles.tipSkip, { backgroundColor: c.accent }]}>
      <Text style={{ color: c.background, fontWeight: '700' }}>Skip summaries</Text>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={preferences.dismissSummaryTip} hitSlop={8}
      testID="navigator-summary-tip-dismiss" style={styles.tipButton}>
      <Text style={{ color: c.muted, fontSize: 20 }}>×</Text>
    </Pressable>
  </Pressable>;
}

const styles = StyleSheet.create({
  floatingTip: { position: 'absolute', left: 12, right: 12, padding: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, elevation: 4, zIndex: 5 },
  tipRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tipSkip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, justifyContent: 'center' },
  settings: { gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  heading: { fontSize: 18, fontWeight: '700' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  explanation: { flex: 1, gap: 4 },
  label: { fontSize: 15, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 18 },
  tip: { gap: 4, marginHorizontal: 12, marginVertical: 6, padding: 12, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  tipHeading: { fontSize: 16, fontWeight: '700' },
  tipActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  tipButton: { justifyContent: 'center', minHeight: 44 },
});
