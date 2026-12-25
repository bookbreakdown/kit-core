import { useEffect, useState, type ReactNode } from 'react';
import { BackHandler, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { usePlaybackClock, usePlayerOptional } from '@libraryofages/player';
import { useShell } from './context';
import { NativeCatalogueList, NativeCourseList } from './NativeNavigationLists';
import { useLocalDay } from './aquinas/useLocalDay';
import { Archives } from './aquinas/Today';
import { NativeDailyArchive, hasDailyArchive } from './NativeDailyArchive';
import { NativeFirstSummaryTip, NativeListeningPreferences } from './NativeListeningPreferences';
import type { Route } from './route';
import { useNativeCanonPlayback } from './NativeCanonPlayback';
import { MenuContext } from './NativeNavigationEntry';
import { NavigatorOverlay, useNavigator } from './navigator/NavigatorProvider';
import { useContinuousPlayback } from './navigator/ContinuousPlayback';

type Panel = 'catalogue' | 'course' | 'devotional' | 'learning' | 'preferences';
function courseFor(route: Route): string | null {
  if (route.name === 'course') return route.courseId;
  if (route.name !== 'document' || route.kind !== 'lesson') return null;
  return /^(.+)\.\d+$/.exec(route.id)?.[1] ?? null;
}

export function NativeNavigationMenu({ children }: { children: ReactNode }) {
  const s = useShell();
  const player = usePlayerOptional();
  const clock = usePlaybackClock();
  const canonPlayback = useNativeCanonPlayback();
  const { colors } = s.theme;
  const courseId = courseFor(s.route);
  const route = s.route;
  const dailyContext = route.name === 'document' && (route.kind === 'devotional' || route.kind === 'learning') ? route.kind : null;
  const currentDailyId = route.name === 'document' && dailyContext ? route.id : undefined;
  const preferenceColors = { ...colors, foreground: colors.text };
  const today = useLocalDay();
  const dailyArchive = hasDailyArchive(s.config);
  const preferredPanel = courseId ? 'course' : dailyContext ?? (dailyArchive && s.route.name === 'tab' && s.route.tab === 'daily' ? 'devotional' : 'catalogue');
  const catalogueLabel = s.config.consumer?.nativeHome?.catalogueLabel ?? s.config.copy?.libraryTitle ?? 'Library';
  const summaries = !!s.config.consumer?.nativeHome?.summaryListening;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [opened, setOpened] = useState(false);
  const [readingFallback, setReadingFallback] = useState<Route | null>(null);
  const [seen, setSeen] = useState<Panel[]>([]);
  // With the navigator configured and the tree loaded, the menu is the tree navigator (spec continuous-bible-navigation);
  // otherwise it is this menu, unchanged.
  const navigator = useNavigator();
  const treeMenu = !!navigator?.active;
  // Continuous playback shows its own one-tap tip (above the dock and the gesture bar).
  const continuous = useContinuousPlayback();
  const [treeOpen, setTreeOpen] = useState<{ at: string | null; audio: boolean } | null>(null);
  const show = (next: Panel) => {
    Keyboard.dismiss();
    setSeen((list) => list.includes(next) ? list : [...list, next]);
    setOpened(true);
    setReadingFallback(null);
    setPanel(next);
  };
  const close = () => {
    Keyboard.dismiss();
    setPanel(null);
  };
  useEffect(() => {
    if (!panel || Platform.OS !== 'android') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { setPanel(null); return true; });
    return () => listener.remove();
  }, [panel]);

  const openReader = (route: Route) => {
    close();
    if (player?.expanded) player.setExpanded(false);
    s.navigate(route);
  };
  const choose = async (route: Route) => {
    if (!canonPlayback || route.name !== 'read' || !(clock?.playing || player?.expanded)) {
      openReader(route);
      return;
    }
    if (canonPlayback.loading) return;
    Keyboard.dismiss();
    setReadingFallback(null);
    if (await canonPlayback.start({ workId: route.workId }, { follow: true })) {
      close();
      player?.setExpanded(false);
    } else {
      setReadingFallback(route);
    }
  };
  const section = (item: Panel, label: string) => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: panel === item }}
    testID={`native-navigation-tab-${item}`} style={[styles.tab, panel === item && { backgroundColor: colors.background }]} onPress={() => { if (item === 'catalogue' && treeMenu) { close(); openTree(); } else show(item); }}>
    <Text style={{ color: panel === item ? colors.accent : colors.text, fontWeight: '600' }}>{label}</Text>
  </Pressable>;
  const area = (tab: 'home' | 'courses' | 'account', label: string) => <Pressable key={tab} accessibilityRole="button"
    style={styles.area} onPress={() => choose({ name: 'tab', tab })}>
    <Text style={{ color: colors.text, fontWeight: '600' }}>{label}</Text>
  </Pressable>;

  const openTree = (options?: { at?: string | null }) => {
    Keyboard.dismiss();
    setTreeOpen({ audio: !!player?.expanded, at: typeof options?.at === 'string' ? options.at : null });
  };
  const contextual = s.config.key === 'aquinas' && preferredPanel !== 'catalogue';
  const openMenu = (options?: { at?: string | null }) => {
    if (treeMenu && (!contextual || options?.at || player?.expanded)) openTree(options);
    else show(preferredPanel);
  };
  const menuOpen = panel !== null || (treeMenu && treeOpen !== null);
  return <MenuContext.Provider value={{ open: openMenu, isOpen: menuOpen }}>
    <View style={styles.body} accessibilityElementsHidden={menuOpen} importantForAccessibility={menuOpen ? 'no-hide-descendants' : 'auto'}>
      {children}
      {summaries && !continuous ? <NativeFirstSummaryTip colors={preferenceColors} onOpenPreferences={() => (treeMenu ? openTree() : show('preferences'))} /> : null}
    </View>
    {treeMenu && treeOpen ? <NavigatorOverlay at={treeOpen.at} onClose={() => setTreeOpen(null)}
      playing={treeOpen.audio && continuous?.nodeId ? { id: continuous.nodeId, select: (node) => {
        void continuous.play(node, { preserveTransport: true });
      } } : undefined} /> : null}
    {opened && (!treeMenu || contextual) ? <View accessibilityElementsHidden={!panel} importantForAccessibility={panel ? 'auto' : 'no-hide-descendants'}
      pointerEvents={panel ? 'auto' : 'none'} style={[styles.overlay, !panel && styles.invisible]} testID={panel ? 'native-navigation-menu' : undefined}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close navigation menu" onPress={close}
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim ?? '#0007' }]} />
      <View accessibilityViewIsModal style={[styles.drawer, { paddingTop: s.insets.top, paddingBottom: s.insets.bottom, backgroundColor: colors.surface }]}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{s.config.identity.name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={close} style={styles.iconButton}>
            <Text style={{ color: colors.text, fontSize: 23 }}>×</Text>
          </Pressable>
        </View>
        <View style={[styles.areas, { borderBottomColor: colors.border }]}>
          {area('home', 'Home')}
          {s.tabs.includes('courses') ? area('courses', 'Courses') : null}
          {s.tabs.includes('account') ? area('account', 'Account') : null}
        </View>
        <View accessibilityRole="tablist" style={[styles.tabs, { borderBottomColor: colors.border }]}>
          {section('catalogue', catalogueLabel)}
          {courseId ? section('course', 'This course') : null}
          {dailyArchive ? section('devotional', 'Devotionals') : null}
          {dailyArchive ? section('learning', 'Daily Learning') : null}
        </View>
        <View style={styles.body}>
          {panel === 'catalogue' && canonPlayback?.loading ? <Text accessibilityLiveRegion="polite" style={{ color: colors.text, padding: 14 }}>Opening recording…</Text> : null}
          {panel === 'catalogue' && readingFallback ? <View style={styles.content}>
            <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>{canonPlayback?.error ?? 'Audio is unavailable for this selection.'}</Text>
            <Pressable accessibilityRole="button" style={styles.area} onPress={() => openReader(readingFallback)}>
              <Text style={{ color: colors.accent, fontWeight: '600' }}>Open text</Text>
            </Pressable>
          </View> : null}
          {seen.includes('catalogue') ? <ScrollView contentContainerStyle={styles.content} style={[styles.body, panel !== 'catalogue' && styles.hidden]} keyboardShouldPersistTaps="handled">
            <NativeCatalogueList onChoose={choose} active={panel === 'catalogue'} />
          </ScrollView> : null}
          {courseId && seen.includes('course') ? <ScrollView key={courseId} contentContainerStyle={styles.content} style={[styles.body, panel !== 'course' && styles.hidden]} keyboardShouldPersistTaps="handled">
            <NativeCourseList courseId={courseId} onChoose={choose} />
          </ScrollView> : null}
          {(['devotional', 'learning'] as const).map(kind =>
            seen.includes(kind) ? <ScrollView key={kind} contentContainerStyle={styles.content} style={[styles.body, panel !== kind && styles.hidden]}>
              {s.config.key === 'aquinas' ? <Archives today={today} only={kind} onChoose={choose} /> :
                <NativeDailyArchive kind={kind} currentId={dailyContext === kind ? currentDailyId : undefined} onNavigate={choose} />}
            </ScrollView> : null)}
          {panel === 'preferences' ? <ScrollView contentContainerStyle={styles.content}>
            <NativeListeningPreferences colors={preferenceColors} />
          </ScrollView> : null}
        </View>
        {summaries ? <Pressable accessibilityRole="button" accessibilityState={{ selected: panel === 'preferences' }}
          onPress={() => show('preferences')} style={[styles.preferences, { borderTopColor: colors.border }]}>
          <Text style={{ color: colors.text, fontWeight: '600' }}>Listening preferences</Text>
        </Pressable> : null}
      </View>
    </View> : null}
  </MenuContext.Provider>;
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFill, zIndex: 10, elevation: 12 },
  invisible: { opacity: 0 },
  hidden: { display: 'none' },
  drawer: { flex: 1, width: '90%', maxWidth: 460 },
  header: { paddingLeft: 16, minHeight: 52, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1, fontSize: 19, fontWeight: '700' },
  iconButton: { minHeight: 44, minWidth: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  areas: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  area: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8, paddingTop: 4, gap: 3, borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { minHeight: 44, paddingHorizontal: 9, justifyContent: 'center', borderTopLeftRadius: 7, borderTopRightRadius: 7 },
  content: { padding: 14 },
  preferences: { borderTopWidth: StyleSheet.hairlineWidth, minHeight: 48, paddingHorizontal: 16, justifyContent: 'center' },
});
