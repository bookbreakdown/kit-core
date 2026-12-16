import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { withLoadedNode, type ContentTreeAnswer, type TreeNode } from '@libraryofages/kit-core';
import { usePlaybackClock, usePlayerOptional } from '@libraryofages/player';
import type { NavigatorConfig } from '../consumer';
import { useShell } from '../context';
import { NavigatorSwitchesProvider, useNavigatorSwitches } from './switches';
import { nodeForPlayback, nodeForRoute, routeForNode } from './routes';
import { TreeNavigator } from './TreeNavigator';
import { usePlaceMemory, type SavedPlace } from './placeMemory';

export interface NavigatorState {
  config: NavigatorConfig;
  /** The app's tree once `/toc` answered; null before, and for good when the API has no tree (the app is as before). */
  tree: ContentTreeAnswer | null;
  /** True when the navigator replaces the old menu: the block is enabled and the tree loaded. */
  active: boolean;
  /** Load an unloaded container's children (`/toc?node=`) and merge them into `tree`; resolves to the merged tree. */
  loadNode(id: string): Promise<ContentTreeAnswer | null>;
  /**
   * The position the menu opens at: the node `setCurrentId` named (continuous playback, Chunk 9), else the open reader
   * route's node, else the player's current item, else the last one known.
   */
  currentId: string | null;
  setCurrentId(id: string | null): void;
  /** The leaf the user last opened from the menu (or null). */
  lastOpened: TreeNode | null;
  /** The menu opened a leaf (kept as the last known position). */
  noteOpened(node: TreeNode): void;
  /** The last item the user was on, kept on the device (Home's "Continue"; Chunk 10). */
  place: SavedPlace | null;
  /** The last item played with the extended-canon switch on (Home's "Beyond the 66" resumes there). */
  extendedPlace: SavedPlace | null;
}

const NavigatorContext = createContext<NavigatorState | null>(null);

/** The navigator when the app's config has a `consumer.navigator` block (enabled), else null. */
export function useNavigator(): NavigatorState | null {
  return useContext(NavigatorContext);
}

/**
 * Loads the tree and keeps the switches for an app whose config enables the navigator. Without the block it renders its
 * children alone. The navigator turns on only when `/toc` answers: until then (and when it answers 404) nothing changes.
 */
export function NavigatorProvider({ navigator, children }: { navigator?: NavigatorConfig; children: ReactNode }) {
  if (!navigator?.enabled) return <>{children}</>;
  return <EnabledNavigator config={navigator}>{children}</EnabledNavigator>;
}

function EnabledNavigator({ config, children }: { config: NavigatorConfig; children: ReactNode }) {
  const s = useShell();
  return <NavigatorSwitchesProvider appKey={s.config.key} kv={s.kv} switches={config.switches}>
    <TreeState config={config}>{children}</TreeState>
  </NavigatorSwitchesProvider>;
}

function TreeState({ config, children }: { config: NavigatorConfig; children: ReactNode }) {
  const s = useShell();
  const clock = usePlaybackClock();
  const [tree, setTreeState] = useState<ContentTreeAnswer | null>(null);
  const treeRef = useRef<ContentTreeAnswer | null>(null);
  const setTree = useCallback((next: ContentTreeAnswer | null) => { treeRef.current = next; setTreeState(next); }, []);
  const [explicit, setCurrentId] = useState<string | null>(null);
  const [lastOpened, setLastOpened] = useState<TreeNode | null>(null);
  const last = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    s.content.toc().then((answer) => {
      if (!live) return;
      if (answer) s.rememberOffers(answer.offers);
      setTree(answer);
    }, () => { /* No tree: the app stays as before. */ });
    return () => { live = false; };
  }, [s.content, setTree]);

  const loadNode = useCallback(async (id: string) => {
    const node = await s.content.tocNode(id);
    const t = treeRef.current;
    if (t) setTree(withLoadedNode(t, node));
    return treeRef.current;
  }, [s.content, setTree]);

  const routeId = tree ? nodeForRoute(tree, s.route) : null;
  const playId = tree && clock ? nodeForPlayback(tree, clock.playlistId, clock.trackIndex) : null;
  const derived = routeId ?? playId ?? lastOpened?.id ?? null;
  if (derived) last.current = derived;
  const currentId = explicit ?? derived ?? last.current;
  const switches = useNavigatorSwitches();
  const { place, extendedPlace } = usePlaceMemory({
    appKey: s.config.key, kv: s.kv, tree, currentId, playing: !!clock?.playing, extendedOn: !!switches?.state.extended,
  });

  const value = useMemo<NavigatorState>(() => ({
    config, tree, active: !!tree, loadNode, currentId, setCurrentId, lastOpened, noteOpened: setLastOpened, place, extendedPlace,
  }), [config, tree, loadNode, currentId, lastOpened, place, extendedPlace]);
  return <NavigatorContext.Provider value={value}>{children}</NavigatorContext.Provider>;
}

/**
 * The fly-out as the shell mounts it: a scrim and a drawer holding `TreeNavigator`. Opening an item navigates to the
 * reader at that item (the existing document routes); the player keeps playing. Closing leaves the screen as it was,
 * app bar included.
 */
export function NavigatorOverlay({ at, onClose, playing }: {
  at?: string | null; onClose(): void;
  /**
   * Continuous playback (Chunk 9): while audio plays, a tapped item plays (greyed or not; the switches only govern what
   * follows), and an item the listening stopped inside opens at that verse.
   */
  playing?: { active: boolean; play(node: TreeNode): void; placeFor(id: string): string | null };
}) {
  const s = useShell();
  const nav = useNavigator();
  const switches = useNavigatorSwitches();
  const player = usePlayerOptional();
  const colors = s.theme.colors;
  const close = useCallback(() => { Keyboard.dismiss(); onClose(); }, [onClose]);
  const openNode = useCallback((node: TreeNode) => {
    const opened = routeForNode(node);
    if (!opened) return;
    nav?.noteOpened(node);
    const verse = playing?.placeFor(node.id) ?? null;
    const route = verse && opened.name === 'read' && !opened.unit ? { ...opened, at: verse } : opened;
    // Show the reader: a full player sheet would cover it. Collapsing it never pauses the audio.
    if (player?.expanded) player.setExpanded(false);
    if (playing?.active) playing.play(node);
    s.navigate(route);
  }, [nav, player, s, playing]);
  if (!nav?.tree || !switches) return null;
  const destinations = (['home', 'courses'] as const).filter((tab) => s.tabs.includes(tab)).map((tab) => ({
    label: tab === 'home' ? 'Home' : 'Courses',
    onPress: () => {
      if (player?.expanded) player.setExpanded(false);
      close();
      s.navigate({ name: 'tab', tab });
    },
  }));
  return <View style={styles.overlay} testID="navigator-menu">
    <Pressable accessibilityRole="button" accessibilityLabel="Close navigation menu" onPress={close}
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim ?? '#0007' }]} />
    <View accessibilityViewIsModal style={styles.drawer}>
      <TreeNavigator tree={nav.tree} currentId={at ?? nav.currentId} switches={switches.switches} switchState={switches.state}
        onToggleSwitch={(id, on) => { void switches.setSwitch(id, on); }} onOpen={openNode} onClose={close}
        destinations={destinations} loadNode={nav.loadNode} theme={s.theme} insets={s.insets}
        rootTitle={nav.config.title} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 10, elevation: 12 },
  drawer: { flex: 1, width: '90%', maxWidth: 460 },
});
