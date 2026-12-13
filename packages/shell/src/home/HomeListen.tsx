import { useCallback, useRef, useState, type ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { findNode, firstPlayable, type DocumentRef, type TreeNode } from '@libraryofages/kit-core';
import { usePlayerOptional } from '@libraryofages/player';
import { isNativeDocumentKind } from '../content';
import { useShell } from '../context';
import { useNavigator } from '../navigator/NavigatorProvider';
import { routeForNode } from '../navigator/routes';
import { useNavigatorSwitches } from '../navigator/switches';
import { placeNode } from '../navigator/placeMemory';
import { documentRoute } from '../route';

/**
 * What a Home row's Listen control starts (Chunk 10). Chunk 9c replaces the control itself with the shared `ListenButton`
 * (which carries the listen state); the swap is one component: `NavigatorHome`'s `Listen` prop, `HomeListenButton` by
 * default.
 */
export type HomeListenTarget =
  | { kind: 'node'; node: TreeNode }
  | { kind: 'document'; document: DocumentRef }
  | { kind: 'course'; courseId: string }
  /** The "Beyond the 66" listen: turns the extended switch on, then resumes the extended place or starts at its first item. */
  | { kind: 'extended' };

export interface HomeListenProps {
  target: HomeListenTarget;
  /** The visible label (default "Listen"). */
  label?: string;
  /** Spoken label (default: the visible label). */
  accessibilityLabel?: string;
  tone?: 'hero' | 'card';
  testID: string;
}
export type HomeListenComponent = ComponentType<HomeListenProps>;

/**
 * Starts a Home target through the shell's existing playback entry (the content API's recording for the item, loaded
 * into the one player), and opens the item: a tree item in the reader, a document in its reader. Locked audio opens the
 * existing offer (`showOffer`) at the item; an item with no narration plays the nearest narrated item the API names.
 */
export function useHomePlayback() {
  const s = useShell();
  const nav = useNavigator();
  const switches = useNavigatorSwitches();
  const player = usePlayerOptional();
  const latest = useRef({ s, nav, switches, player });
  latest.current = { s, nav, switches, player };

  const playNode = useCallback(async (node: TreeNode): Promise<boolean> => {
    const { s: shell, nav: navigator, player: p } = latest.current;
    const tree = navigator?.tree ?? null;
    const route = routeForNode(node);
    // An item with no narration plays the nearest narrated item the API names (usually the book's summary).
    const heard = node.listen?.state === 'notNarrated' && node.listen.nearestId && tree ? findNode(tree, node.listen.nearestId) ?? node : node;
    const opened = heard !== node && routeForNode(heard) ? heard : node;
    const openedRoute = routeForNode(opened) ?? route;
    navigator?.noteOpened(opened);
    if (heard.listen?.state === 'locked') {
      if (openedRoute) shell.navigate(openedRoute);
      shell.showOffer(heard.listen.offerKey ?? null);
      return true;
    }
    const t = heard.target;
    if (!p || !t?.editionId || heard.playable === false) {
      if (openedRoute) shell.navigate(openedRoute);
      return false;
    }
    const unit = t.unit ? (t.path ?? t.unit) : null;
    const answer = await shell.content.audio(t.workId, t.editionId, unit);
    shell.rememberOffers(answer.offers);
    if (!answer.playlist.tracks.length) {
      if (openedRoute) shell.navigate(openedRoute);
      shell.showOffer(Object.keys(answer.offers)[0] ?? null);
      return true;
    }
    const trackIndex = Math.min(Math.max(0, t.trackIndex ?? 0), answer.playlist.tracks.length - 1);
    if (p.playing) p.pause();
    await p.load(answer.playlist, { trackIndex, positionSeconds: heard.clip?.startSeconds ?? 0 });
    p.play();
    if (openedRoute) shell.navigate(openedRoute);
    return true;
  }, []);

  const playDocument = useCallback(async (document: DocumentRef): Promise<boolean> => {
    const { s: shell, nav: navigator, player: p } = latest.current;
    if (document.kind === 'tree') {
      const node = navigator?.tree ? findNode(navigator.tree, document.id) : null;
      return node ? playNode(node) : false;
    }
    const route = documentRoute(document);
    if (!p || !isNativeDocumentKind(document.kind)) {
      if (route) shell.navigate(route);
      return false;
    }
    const answer = await shell.content.audioRef(document.kind, document.id);
    shell.rememberOffers(answer.offers);
    if (answer.playlist.tracks.length) {
      if (p.playing) p.pause();
      await p.load(answer.playlist, { trackIndex: 0, positionSeconds: 0 });
      p.play();
    } else {
      shell.showOffer(Object.keys(answer.offers)[0] ?? null);
    }
    if (route) shell.navigate(route);
    return true;
  }, [playNode]);

  const listen = useCallback(async (target: HomeListenTarget): Promise<boolean> => {
    const { s: shell, nav: navigator, switches: sw } = latest.current;
    if (target.kind === 'node') return playNode(target.node);
    if (target.kind === 'document') return playDocument(target.document);
    if (target.kind === 'course') {
      const answer = await shell.content.course(target.courseId);
      shell.rememberOffers(answer.offers);
      const lesson = answer.course.lessons[0];
      if (!lesson) { shell.navigate({ name: 'course', courseId: target.courseId }); return false; }
      return playDocument(lesson.document);
    }
    // Beyond the 66: the switch goes on (and stays on), then the extended place resumes or the extended listen starts.
    if (!navigator?.tree || !sw) return false;
    await sw.setSwitch('extended', true);
    const state = { ...sw.state, extended: true };
    if (navigator.extendedPlace) return playNode(placeNode(navigator.tree, navigator.extendedPlace));
    let step = firstPlayable(navigator.tree, navigator.tree.root.id, sw.treeSwitches, state, { audioOnly: true });
    for (let guard = 0; step && 'pending' in step && guard < 8; guard++) {
      await navigator.loadNode(step.pending.id);
      const tree = latest.current.nav?.tree;
      if (!tree) return false;
      step = firstPlayable(tree, tree.root.id, sw.treeSwitches, state, { audioOnly: true });
    }
    return step && 'node' in step ? playNode(step.node) : false;
  }, [playNode, playDocument]);

  return { listen };
}

/** The default Home Listen control: a pill that starts the target (see `useHomePlayback`). */
export function HomeListenButton({ target, label = 'Listen', accessibilityLabel, tone = 'card', testID }: HomeListenProps) {
  const { theme, config } = useShell();
  const colors = config.consumer?.colors;
  const { listen } = useHomePlayback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const hero = tone === 'hero';
  const press = async () => {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      await listen(target);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return <View style={styles.wrap}>
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ busy }}
      testID={testID} onPress={() => { void press(); }}
      style={[styles.button, hero
        ? { backgroundColor: colors?.gold ?? theme.colors.accent }
        : { borderColor: theme.colors.accent, borderWidth: 1 }]}>
      <Text accessibilityElementsHidden importantForAccessibility="no" style={[styles.icon, { color: hero ? colors?.hero ?? theme.colors.background : theme.colors.accent }]}>▶</Text>
      <Text style={[styles.label, { color: hero ? colors?.hero ?? theme.colors.background : theme.colors.accent }]}>{busy ? 'Opening…' : label}</Text>
    </Pressable>
    {error ? <Text accessibilityLiveRegion="polite" style={[styles.error, { color: hero ? colors?.ink ?? theme.colors.text : theme.colors.text }]}>
      Audio couldn’t start. Tap to try again.
    </Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  wrap: { gap: 4, alignItems: 'flex-start' },
  button: { minHeight: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 22, paddingHorizontal: 14 },
  icon: { fontSize: 12 },
  label: { fontSize: 14, fontWeight: '700' },
  error: { fontSize: 12 },
});
