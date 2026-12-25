import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { findNode, withLoadedNode, type ContentTreeAnswer, type TreeNode } from '@libraryofages/kit-core';
import { usePlaybackClock, usePlayerOptional } from '@libraryofages/player';
import { useDialogFocus } from '@libraryofages/reader';
import type { NavigatorConfig } from '../consumer';
import { useAuth } from '@libraryofages/auth';
import { useShell } from '../context';
import { NavigatorSwitchesProvider, useNavigatorSwitches } from './switches';
import { nodeForPlayback, nodeForRoute, routeForNode } from './routes';
import type { Arrival } from '../route';
import { TreeNavigator } from './TreeNavigator';
import { usePlaceMemory, type SavedPlace } from './placeMemory';

type SyncMode = 'following' | 'detached' | 'off';

export interface NavigatorState {
  config: NavigatorConfig;
  /** The app's tree once `/toc` answered; null before, and for good when the API has no tree (the app is as before). */
  tree: ContentTreeAnswer | null;
  /** True when the navigator replaces the old menu: the block is enabled and the tree loaded. */
  active: boolean;
  /** Load an unloaded container's children (`/toc?node=`) and merge them into `tree`; resolves to the merged tree. */
  loadNode(id: string): Promise<ContentTreeAnswer | null>;
  /** The reader turned a page of the place on screen: it counts as reached now, not only looked at. */
  noteReached(): void;
  currentId: string | null;
  sync: SyncMode | null;
  setSync(mode: SyncMode): void;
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
  // Keep the user's follow intent across document changes and process restarts.
  // Until hydration completes, never move a restored reader.
  const syncKey = s.config.key + ':read-along:mode';
  const [sync, updateSync] = useState<SyncMode | null>(null);
  useEffect(() => {
    let live = true;
    void s.kv.get(syncKey).catch(() => null).then(saved => {
      if (live) updateSync(current => current ?? (saved === 'off' || saved === 'detached' ? saved : 'following'));
    });
    return () => { live = false; };
  }, [s.kv, syncKey]);
  const setSync = useCallback((mode: SyncMode) => {
    updateSync(mode);
    void s.kv.set(syncKey, mode).catch(() => {});
  }, [s.kv, syncKey]);
  const playRevision = clock?.playRevision;
  const lastPlay = useRef(playRevision);
  useEffect(() => {
    if (!s.config.features.readAlong || !playRevision || playRevision === lastPlay.current) return;
    lastPlay.current = playRevision;
    setSync('following');
  }, [playRevision, s.config.features.readAlong, setSync]);
  const [lastOpened, setLastOpened] = useState<TreeNode | null>(null);
  const last = useRef<string | null>(null);
  const lastAt = useRef<string | null>(null);
  // A website is often a shared browser: each account has its own last place, and the next person does not meet it.
  const auth = useAuth();
  const owner = !s.webReader ? s.config.key : auth.status === 'restoring' ? null : auth.user ? `${s.config.key}:account-${auth.user.id}` : s.config.key;
  const lastOwner = useRef(owner);
  if (lastOwner.current !== owner) {
    if (lastOwner.current !== null) { last.current = null; lastAt.current = null; }
    lastOwner.current = owner;
  }

  useEffect(() => {
    let live = true;
    s.content.toc().then((answer) => {
      if (!live) return;
      if (answer) s.rememberOffers(answer.offers);
      setTree(answer);
    }, () => { /* No tree: the app stays as before. */ });
    return () => { live = false; };
  }, [s.content, s.rememberOffers, setTree]);

  const loadNode = useCallback(async (id: string) => {
    const node = await s.content.tocNode(id, s.rememberOffers);
    const t = treeRef.current;
    if (t) setTree(withLoadedNode(t, node));
    return treeRef.current;
  }, [s.content, s.rememberOffers, setTree]);

  // Direct links and restored sessions bypass the drawer that normally loads
  // Summa articles. Reading and listening may need two different questions.
  const player = usePlayerOptional();
  const readingUnit = s.route.name === 'read' ? s.route.unit : null;
  const audioUnit = player?.playlist?.ref?.nodeId;
  const questionFor = (unit: unknown) => {
    if (!tree || tree.vertical !== 'aquinas' || typeof unit !== 'string' || findNode(tree, unit)) return null;
    const parent = findNode(tree, unit.slice(0, unit.lastIndexOf('.')));
    return parent?.kind === 'question' && !parent.children ? parent.id : null;
  };
  const readingQuestion = questionFor(readingUnit);
  const audioQuestion = questionFor(audioUnit);
  useEffect(() => {
    let live = true;
    const ids = [...new Set([readingQuestion, audioQuestion])].filter((id): id is string => !!id);
    if (!ids.length) return;
    void Promise.allSettled(ids.map(id => s.content.tocNode(id, s.rememberOffers))).then(results => {
      if (!live || !treeRef.current) return;
      let next = treeRef.current;
      for (const result of results) {
        if (result.status === 'fulfilled') next = withLoadedNode(next, result.value);
      }
      // Failed questions remain available for a retry through the drawer.
      if (next !== treeRef.current) setTree(next);
    });
    return () => { live = false; };
  }, [readingQuestion, audioQuestion, s.content, s.rememberOffers, setTree]);

  // When the reader came to the place on screen: a menu's pick or a turned page counts, a link that was only opened does not.
  const reached = useRef<{ key: string; arrival?: Arrival; at: number }>({ key: '', at: 0 });
  const [, setReached] = useState(0);
  if (s.route.name === 'read') {
    const { workId, editionId, unit, arrival } = s.route;
    const key = `${workId}|${editionId}|${unit ?? ''}`;
    if (reached.current.key !== key || (arrival && reached.current.arrival !== arrival)) {
      reached.current = { key, arrival, at: arrival?.from === 'pick' ? Date.now() : arrival?.from === 'restored' ? arrival.at : 0 };
    }
  }
  const noteReached = useCallback(() => { const at = Date.now(); reached.current = { ...reached.current, at }; setReached(at); }, []);
  const routeId = tree ? nodeForRoute(tree, s.route) : null;
  const playId = tree && clock ? nodeForPlayback(tree, clock.playlistId, clock.trackIndex) : null;
  if (routeId) { last.current = routeId; lastAt.current = s.route.name === 'read' ? s.route.at : null; }
  const readingId = routeId ?? last.current ?? lastOpened?.id ?? null;
  const currentId = readingId ?? playId;
  const switches = useNavigatorSwitches();
  const { place, extendedPlace } = usePlaceMemory({
    appKey: owner, ...(owner === s.config.key ? {} : { before: s.config.key }), kv: s.kv, tree, currentId: readingId, at: lastAt.current, audioId: playId, playing: !!clock?.playing, extendedOn: !!switches?.state.extended, ...(s.webReader ? { stamp: reached.current.at } : {}),
  });

  const value = useMemo<NavigatorState>(() => ({
    config, tree, active: !!tree, loadNode, noteReached, currentId, sync, setSync, lastOpened, noteOpened: setLastOpened, place, extendedPlace,
  }), [config, tree, loadNode, noteReached, currentId, sync, setSync, lastOpened, place, extendedPlace]);
  return <NavigatorContext.Provider value={value}>{children}</NavigatorContext.Provider>;
}

/**
 * The fly-out as the shell mounts it: a scrim and a drawer holding `TreeNavigator`. Opening an item navigates to the
 * reader at that item (the existing document routes); the player keeps playing. Closing leaves the screen as it was,
 * app bar included.
 */
export function NavigatorOverlay({ at, onClose, playing }: {
  at?: string | null; onClose(): void;
  playing?: { id: string; select(node: TreeNode): void };
}) {
  const s = useShell();
  const nav = useNavigator();
  const switches = useNavigatorSwitches();
  const player = usePlayerOptional();
  const colors = s.theme.colors;
  const close = useCallback(() => { Keyboard.dismiss(); onClose(); }, [onClose]);
  const openNode = useCallback((node: TreeNode) => {
    if (playing) { playing.select(node); return; }
    const route = routeForNode(node);
    if (!route) return;
    if (player?.playlist && nav?.sync === 'following') nav.setSync('detached');
    nav?.noteOpened(node);
    if (player?.expanded) player.setExpanded(false);
    s.navigate(route.name === 'read' ? { ...route, arrival: { from: 'pick' } } : route);
  }, [nav, player, s, playing]);
  const panel = useDialogFocus(!!s.webReader, close);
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
    <View ref={panel} accessibilityViewIsModal style={styles.drawer} {...(s.webReader ? { role: 'dialog', 'aria-label': nav.config.title, tabIndex: -1 } as object : {})}>
      <TreeNavigator tree={nav.tree} currentId={playing?.id ?? at ?? nav.currentId} switches={switches.switches} switchState={switches.state}
        onToggleSwitch={(id, on) => { void switches.setSwitch(id, on); }} onOpen={openNode} onClose={close}
        destinations={destinations} loadNode={nav.loadNode} theme={s.theme} insets={s.insets}
        rootTitle={playing ? (s.config.key === 'aquinas' ? 'Audio articles' : 'Audio chapters') : nav.config.title} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 10, elevation: 12 },
  drawer: { flex: 1, width: '90%', maxWidth: 460 },
});
