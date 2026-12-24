import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View,
  type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent,
} from 'react-native';
import {
  findNode, isGreyed, isLeafKind, isUnloaded, pathTo,
  type ContentTreeAnswer, type SwitchState, type Theme, type TreeNode, type TreeSwitch,
} from '@libraryofages/kit-core';

/** A switch as the menu shows it: kit-core's `TreeSwitch` with its label (and one optional line under it). */
export type TreeNavigatorSwitch = TreeSwitch & { label: string; description?: string };

export interface TreeNavigatorProps {
  /** The `/toc` tree (immutable; a loaded node arrives as a new tree from `withLoadedNode`). */
  tree: ContentTreeAnswer;
  /** The shared position: the menu opens at `pathTo(currentId)` with it marked "now". */
  currentId?: string | null;
  /** The switches bar, fixed at the top (none: no bar). */
  switches: readonly TreeNavigatorSwitch[];
  switchState: SwitchState;
  /** A switch control was flipped. The menu never flips a switch itself. */
  onToggleSwitch(id: string, on: boolean): void;
  /** A leaf was tapped (a shortcut resolves to its target first). The menu then calls `onClose`. */
  onOpen(node: TreeNode): void;
  onClose(): void;
  /** App destinations stay visible above the contents at every depth. */
  destinations?: readonly { label: string; onPress(): void }[];
  /** Load an unloaded container (`/toc?node=`); the host passes the merged tree back in `tree`. */
  loadNode?(id: string): Promise<unknown>;
  theme: Theme;
  /** The heading at the top level (default: the tree root's title). */
  rootTitle?: string;
  insets?: { top: number; bottom: number };
}

type Section = { key: string; title?: string; nodes: TreeNode[]; next?: boolean };
type Chunk = { kind: 'grid'; nodes: TreeNode[] } | { kind: 'row'; node: TreeNode };

const resolveRef = (tree: ContentTreeAnswer, node: TreeNode): TreeNode | null => {
  let n: TreeNode | null = node;
  for (let hops = 0; n?.refId && hops < 8; hops++) n = findNode(tree, n.refId);
  return n && !n.refId ? n : null;
};
const isBand = (n: TreeNode) => n.kind === 'group' && !!n.children?.length && n.children.every((c) => c.kind === 'group');
const canonNumber = (n: TreeNode) => /^canon-book-(\d+)$/.exec(n.id)?.[1] ?? null;
const lastNumber = (n: TreeNode) => /\.(\d+)$/.exec(n.id)?.[1] ?? null;
const isChapterCell = (n: TreeNode) => n.kind === 'chapter' && !n.refId && /^\d+$/.test(n.title);
const minutes = (s?: number | null) => (s && s > 0 ? `${Math.max(1, Math.round(s / 60))} min` : null);

/** Children a tap can land on: a container with loaded children, or an unloaded one that has some. */
function hasChildren(n: TreeNode) {
  return isUnloaded(n) ? (n.childCount ?? 1) > 0 : !!n.children?.length;
}

/** What a level shows: groups become section headers (a band names its first division), loose items their own section. */
function sectionsOf(level: TreeNode, parent: TreeNode | null, visible: (node: TreeNode) => boolean, includeOn: boolean): Section[] {
  const out: Section[] = [];
  // Extended-only additions can be shortcuts to chapters of the same volume.
  // Keep the named shortcut and omit a second copy under "The whole book".
  const shortcuts = new Set<string>();
  let loose: Section | null = null;
  const walk = (children: TreeNode[], prefix: string | null) => {
    let first = prefix;
    for (const c of children) {
      if (c.kind === 'group' && c.children && !c.refId) {
        loose = null;
        if (isBand(c)) { walk(c.children, c.title); continue; }
        const nodes = c.children.filter(visible);
        if (!nodes.length) continue;
        if (includeOn) for (const node of nodes) if (node.refId) shortcuts.add(node.refId);
        const distinct = first && first !== c.title.replace(/^The /, '');
        out.push({ key: c.id, title: distinct ? `${first} · ${c.title}` : c.title, nodes });
        first = null;
        continue;
      }
      if (!visible(c) || shortcuts.has(c.id)) continue;
      if (!loose) {
        loose = { key: `${level.id}:items:${out.length}`, title: !includeOn && out.length && (level.kind === 'book' || level.kind === 'part') ? 'The whole book' : undefined, nodes: [] };
        out.push(loose);
      }
      loose.nodes.push(c);
    }
  };
  walk(level.children ?? [], null);
  if (level.kind === 'question' && parent?.children) {
    const i = parent.children.findIndex((c) => c.id === level.id);
    const next = i >= 0 ? parent.children[i + 1] : undefined;
    if (next && next.kind === 'question' && visible(next)) out.push({ key: `${level.id}:next`, title: 'Next question', nodes: [next], next: true });
  }
  return out;
}

function chunksOf(nodes: TreeNode[]): Chunk[] {
  const out: Chunk[] = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (isChapterCell(n)) {
      if (last?.kind === 'grid') last.nodes.push(n);
      else out.push({ kind: 'grid', nodes: [n] });
    } else out.push({ kind: 'row', node: n });
  }
  return out;
}

/** The levels the menu opens with: the root, then every container on the way to the current node that is not a group. */
function initialStack(tree: ContentTreeAnswer, currentId?: string | null): string[] {
  const stack = [tree.root.id];
  if (!currentId) return stack;
  const path = pathTo(tree, currentId);
  for (const n of path.slice(1)) {
    if (isLeafKind(n.kind) || n.kind === 'group') continue;
    // A level with one child is never shown (a tap opens that child directly), so the menu does not open at it.
    if (n.children?.length === 1) continue;
    stack.push(n.id);
  }
  return stack;
}

function levelTitle(level: TreeNode, rootTitle: string | undefined, isRoot: boolean) {
  if (isRoot) return rootTitle ?? level.title;
  if (level.kind === 'question') {
    const q = lastNumber(level);
    return q ? `Q. ${q} · ${level.title}` : level.title;
  }
  return level.title;
}

/**
 * The fly-out table of contents over a content tree (spec continuous-bible-navigation M1–M5, M13–M15). Levels with a back
 * arrow and a breadcrumb; the switches bar fixed at the top; opens at the current position. Tapping a book, part,
 * treatise or question drills (never navigates or closes); tapping an item opens it and closes the menu. Active switches hide
 * skipped rows and empty divisions. It knows nothing of the shell's routes or the player: the host opens the item.
 */
export function TreeNavigator({
  tree, currentId, switches, switchState, onToggleSwitch, onOpen, onClose, destinations, loadNode, theme, rootTitle, insets,
}: TreeNavigatorProps) {
  const c = theme.colors;
  const [stack, setStack] = useState<string[]>(() => initialStack(tree, currentId));
  const [loadError, setLoadError] = useState<string | null>(null);
  // A level pushed by a tap before its children were loaded: once they arrive, the one-child rule applies to it.
  const [autoFrom, setAutoFrom] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const offsets = useRef(new Map<string, number>());
  const restore = useRef<number | null>(null);
  const scrolledToNow = useRef(new Set<string>());
  const loading = useRef(new Set<string>());

  const nowIds = useMemo(() => new Set(currentId ? pathTo(tree, currentId).map((n) => n.id) : []), [tree, currentId]);
  const filtering = switches.some(sw => switchState[sw.id]);
  const visible = useCallback((node: TreeNode) => !filtering || !isGreyed(tree, node.id, switches, switchState),
    [filtering, tree, switches, switchState]);
  // A filter can exclude the open book. Return to the nearest visible level without
  // changing the route, playback position or the remembered reading selection.
  const hiddenAt = stack.findIndex((id, i) => i > 0 && filtering && isGreyed(tree, id, switches, switchState));
  useEffect(() => {
    if (hiddenAt < 0) return;
    setAutoFrom(null);
    setLoadError(null);
    restore.current = 0;
    setStack(s => s.slice(0, hiddenAt));
  }, [hiddenAt]);
  const levelId = stack[stack.length - 1];
  const level = findNode(tree, levelId) ?? tree.root;
  const isRoot = stack.length === 1;
  const parent = stack.length > 1 ? findNode(tree, stack[stack.length - 2]) : null;
  const includeOn = switches.some((s) => s.includesFlag && switchState[s.id] === true);

  const open = useCallback((node: TreeNode) => {
    onOpen(node);
    onClose();
  }, [onOpen, onClose]);

  /** Where a tap on a container lands: through every one-child level; a single leaf opens. */
  const landing = useCallback((start: TreeNode): { level: TreeNode } | { leaf: TreeNode } | null => {
    let n: TreeNode = start;
    for (let hops = 0; hops < 16; hops++) {
      if (isUnloaded(n)) return { level: n };
      const kids = n.children ?? [];
      if (kids.length !== 1) return kids.length ? { level: n } : null;
      const only = resolveRef(tree, kids[0]);
      if (!only) return null;
      if (isLeafKind(only.kind)) return { leaf: only };
      n = only;
    }
    return { level: n };
  }, [tree]);

  const drill = (node: TreeNode, replace = false) => {
    const to = landing(node);
    if (!to) return;
    if ('leaf' in to) { open(to.leaf); return; }
    if (!offsets.current.has(levelId)) offsets.current.set(levelId, 0);
    setLoadError(null);
    if (isUnloaded(to.level)) setAutoFrom(to.level.id);
    setStack((s) => (replace ? [...s.slice(0, -1), to.level.id] : [...s, to.level.id]));
    restore.current = 0;
  };

  const press = (node: TreeNode, next = false) => {
    const target = resolveRef(tree, node);
    if (!target) return;
    if (isLeafKind(target.kind)) { open(target); return; }
    drill(target, next);
  };

  const back = useCallback(() => {
    if (stack.length <= 1) return false;
    const up = stack[stack.length - 2];
    restore.current = offsets.current.get(up) ?? 0;
    setLoadError(null);
    setStack((s) => s.slice(0, -1));
    return true;
  }, [stack]);

  // Android back goes up a level, then closes.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (!back()) onClose(); return true; });
    return () => sub.remove();
  }, [back, onClose]);

  // An unloaded level loads its children (the host merges them into `tree`).
  useEffect(() => {
    if (!isUnloaded(level) || !loadNode || loading.current.has(level.id)) return;
    const id = level.id;
    loading.current.add(id);
    let live = true;
    loadNode(id).catch(() => { if (live) setLoadError('This part of the contents did not load.'); })
      .finally(() => { loading.current.delete(id); });
    return () => { live = false; };
  }, [level, loadNode]);

  // Once a tapped level's children arrive, one child means the tap opens that child directly.
  useEffect(() => {
    if (!autoFrom || autoFrom !== levelId || isUnloaded(level)) return;
    setAutoFrom(null);
    if (level.children?.length === 1) {
      const to = landing(level);
      if (to && 'leaf' in to) { setStack((s) => s.slice(0, -1)); open(to.leaf); }
      else if (to && to.level.id !== level.id) setStack((s) => [...s.slice(0, -1), to.level.id]);
    }
  }, [autoFrom, levelId, level, landing, open]);

  // Back returns to the parent at its previous scroll position.
  useEffect(() => {
    if (restore.current === null) return;
    const y = restore.current;
    restore.current = null;
    scrollRef.current?.scrollTo({ y, animated: false });
  }, [levelId]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => { offsets.current.set(levelId, e.nativeEvent.contentOffset.y); };
  // On first showing a level, scroll so the "now" row is in view (its y is inside its section, and a cell's inside its grid).
  const ys = useRef(new Map<string, number>());
  const atY = (key: string) => (e: LayoutChangeEvent) => { ys.current.set(key, e.nativeEvent.layout.y); };
  const onNowLayout = (section: string, grid: string | null) => (e: LayoutChangeEvent) => {
    if (scrolledToNow.current.has(levelId) || offsets.current.has(levelId)) return;
    scrolledToNow.current.add(levelId);
    const own = e.nativeEvent.layout.y;
    setTimeout(() => {
      const y = (ys.current.get(section) ?? 0) + (grid ? ys.current.get(grid) ?? 0 : 0) + own - 120;
      if (y > 0) scrollRef.current?.scrollTo({ y, animated: false });
    }, 0);
  };

  const crumbs = useMemo(() => {
    const path = pathTo(tree, levelId);
    if (path.length < 2) return null;
    return path.filter((n, i) => i === 0 || !isBand(n)).map((n, i) => (i === 0 ? rootTitle ?? n.title : n.title)).join(' › ');
  }, [tree, levelId, rootTitle]);

  const meta = (n: TreeNode): string | null => {
    const target = n.refId ? resolveRef(tree, n) : n;
    if (n.kind === 'summary') return minutes(n.durationSeconds);
    if (n.refId && target) return target.kind === 'chapter' ? `ch. ${target.target?.path ?? target.title}` : null;
    if (n.kind === 'extract' && n.target?.path) {
      const { path, endPath } = n.target;
      if (!endPath) return path ?? null;
      const [a, b] = [path!.split(':'), endPath.split(':')];
      return a[0] === b[0] && a.length === 2 && b.length === 2 ? `${a[0]}:${a[1]}–${b[1]}` : `${path}–${endPath}`;
    }
    if (n.kind === 'treatise') {
      const qs = (n.children ?? []).map(lastNumber).filter(Boolean) as string[];
      if (qs.length) return qs.length === 1 ? `q. ${qs[0]}` : `q. ${qs[0]}–${qs[qs.length - 1]}`;
      return n.counts?.questions ? `${n.counts.questions} questions` : null;
    }
    if (n.kind === 'question') {
      const count = n.counts?.articles ?? n.childCount ?? n.children?.length;
      return count ? `${count} ${count === 1 ? 'article' : 'articles'}` : null;
    }
    if (n.kind === 'book' || n.kind === 'part') {
      const parts = (n.children ?? []).filter((k) => k.kind === 'part' && visible(k)).length;
      if (parts > 1) return `${parts} parts`;
    }
    return null;
  };

  const rowTitle = (n: TreeNode) => {
    if (n.kind === 'article') {
      const i = n.displayTitle.indexOf(': ');
      return i >= 0 ? n.displayTitle.slice(i + 2) : n.title;
    }
    return n.title;
  };

  const row = (n: TreeNode, sectionKey: string, next = false) => {
    const target = resolveRef(tree, n);
    const leaf = !!target && isLeafKind(target.kind);
    const drillable = !!target && !leaf && hasChildren(target);
    const disabled = !target || (!leaf && !drillable);
    const now = nowIds.has(n.id) || (!!target && nowIds.has(target.id) && leaf);
    const number = n.kind === 'book' ? canonNumber(n) : n.kind === 'article' || n.kind === 'question' ? lastNumber(n) : null;
    const info = meta(n);
    const tag = includeOn && n.extendedTag ? n.extendedTag : null;
    const ink = disabled ? c.muted : c.text;
    const label = [rowTitle(n), tag, info, now ? 'now' : null, disabled ? 'not available yet' : null]
      .filter(Boolean).join(', ');
    return <Pressable key={n.id} testID={`navigator-row-${n.id}`} onPress={() => press(n, next)} disabled={disabled}
      onLayout={now ? onNowLayout(sectionKey, null) : undefined}
      accessibilityRole="button" accessibilityLabel={label} accessibilityHint={drillable ? 'Shows what it contains' : leaf ? 'Opens it' : undefined}
      accessibilityState={{ selected: now, disabled }}
      style={[styles.row, now && { backgroundColor: c.selected ?? c.surface },
        n.kind === 'summary' && [styles.summary, { borderColor: c.border, backgroundColor: c.surface }]]}>
      {n.kind === 'summary' ? <Text style={[styles.icon, { color: ink }]} accessibilityElementsHidden importantForAccessibility="no" {...(Platform.OS === 'web' ? { 'aria-hidden': true } : {})}>🎧</Text> : null}
      {number ? <Text style={[styles.number, { color: c.muted }]}>{number}</Text> : null}
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: ink, fontFamily: theme.fonts.sans }, now && styles.bold]}>
          {rowTitle(n)}{now ? <Text testID={`navigator-now-${n.id}`} style={[styles.now, { color: c.accent }]}>{'  • now'}</Text> : null}
        </Text>
        {!number && n.kind === 'book' && disabled ? <Text style={[styles.meta, { color: c.muted }]}>Not available yet</Text> : null}
      </View>
      {tag ? <Text testID={`navigator-tag-${n.id}`} style={[styles.tag, { color: c.accent, backgroundColor: c.selected ?? c.surface }]}>{tag}</Text> : null}
      {info ? <Text style={[styles.meta, { color: c.muted }]}>{info}</Text> : null}
      {drillable ? <Text style={[styles.chevron, { color: c.text }]} accessibilityElementsHidden importantForAccessibility="no" {...(Platform.OS === 'web' ? { 'aria-hidden': true } : {})}>›</Text> : null}
    </Pressable>;
  };

  const grid = (nodes: TreeNode[], key: string, sectionKey: string) => <View key={key} style={styles.grid} testID={`navigator-grid-${key}`} onLayout={atY(key)}>
    {nodes.map((n) => {
      const now = nowIds.has(n.id);
      return <Pressable key={n.id} testID={`navigator-row-${n.id}`} onPress={() => press(n)} onLayout={now ? onNowLayout(sectionKey, key) : undefined}
        accessibilityRole="button" accessibilityLabel={[n.displayTitle, now ? 'now' : null].filter(Boolean).join(', ')}
        accessibilityState={{ selected: now }}
        style={[styles.cell, { borderColor: c.border, backgroundColor: now ? c.accent : c.surface }]}>
        <Text testID={now ? `navigator-now-${n.id}` : undefined}
          style={[styles.cellText, { color: now ? c.onAccent ?? c.background : c.text }]}>{n.title}</Text>
      </Pressable>;
    })}
  </View>;

  const sections = useMemo(() => isUnloaded(level) ? [] : sectionsOf(level, parent, visible, includeOn), [level, parent, visible, includeOn]);
  // Home's Browse tiles name a group, which is a heading rather than a selectable row.
  const requested = isRoot && currentId ? findNode(tree, currentId) : null;
  const group = requested?.kind === 'group' && requested !== tree.root ? requested : null;
  const target = group && sections.find(section => pathTo(tree, section.key).some(n => n.id === group.id));
  const jumpDone = useRef(false);
  const sectionLayout = (key: string) => (event: LayoutChangeEvent) => {
    const y = event.nativeEvent.layout.y;
    ys.current.set(key, y);
    if (!jumpDone.current && target?.key === key) {
      jumpDone.current = true;
      offsets.current.set(levelId, y);
      scrollRef.current?.scrollTo({ y, animated: false });
    }
  };
  const backLabel = parent ? `Back to ${parent.id === tree.root.id ? rootTitle ?? parent.title : parent.title}` : 'Back';

  return <View style={[styles.panel, { backgroundColor: c.background, paddingTop: insets?.top ?? 0, paddingBottom: insets?.bottom ?? 0 }]} testID="tree-navigator">
    <View style={styles.header}>
      {!isRoot ? <Pressable onPress={back} accessibilityRole="button" accessibilityLabel={backLabel} testID="navigator-back" style={styles.iconButton}>
        <Text style={{ color: c.text, fontSize: 28 }} accessibilityElementsHidden importantForAccessibility="no">‹</Text>
      </Pressable> : null}
      <Text accessibilityRole="header" numberOfLines={2} testID="navigator-title" style={[styles.title, { color: c.text, fontFamily: theme.fonts.sans }]}>
        {levelTitle(level, rootTitle, isRoot)}
      </Text>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close menu" testID="navigator-close" style={styles.iconButton}>
        <Text style={{ color: c.text, fontSize: 24 }} accessibilityElementsHidden importantForAccessibility="no">×</Text>
      </Pressable>
    </View>
    {destinations?.length ? <View style={[styles.destinations, { borderBottomColor: c.border }]}>
      {destinations.map(({ label, onPress }) => <Pressable key={label} accessibilityRole="button"
        onPress={onPress} style={styles.destination}>
        <Text style={{ color: c.accent, fontSize: 16, fontWeight: '700' }}>{label}</Text>
      </Pressable>)}
    </View> : null}
    {crumbs ? <Text testID="navigator-breadcrumb" style={[styles.crumbs, { color: c.muted }]} numberOfLines={2}>{crumbs}</Text> : null}
    {switches.length ? <View style={[styles.switches, { borderColor: c.border, backgroundColor: c.surface }]} testID="navigator-switches">
      {switches.map((sw, i) => <View key={sw.id} style={[styles.switchRow, i > 0 && { borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
        <View style={styles.rowText}>
          <Text style={[styles.switchLabel, { color: c.text }]}>{sw.label}</Text>
          {isRoot && sw.description ? <Text style={[styles.meta, { color: c.muted }]}>{sw.description}</Text> : null}
        </View>
        <Switch testID={`navigator-switch-${sw.id}`} accessibilityLabel={sw.label} value={switchState[sw.id] === true}
          onValueChange={(on) => onToggleSwitch(sw.id, on)} />
      </View>)}
    </View> : null}
    <ScrollView ref={scrollRef} style={styles.body} contentContainerStyle={styles.content} onScroll={onScroll} scrollEventThrottle={64}
      keyboardShouldPersistTaps="handled" testID={`navigator-level-${levelId}`}>
      {isUnloaded(level) ? <Text accessibilityLiveRegion="polite" style={[styles.status, { color: loadError ? c.danger ?? c.accent : c.muted }]}>
        {loadError ?? 'Loading…'}
      </Text> : null}
      {group && !target && filtering ? <View style={styles.status} accessibilityLiveRegion="polite">
        <Text style={{ color: c.text }}>{group.title} is hidden by your filters.</Text>
        <Pressable accessibilityRole="button" style={styles.destination} onPress={() => {
          for (const sw of switches) if (switchState[sw.id] && isGreyed(tree, group.id, switches, { [sw.id]: true })) onToggleSwitch(sw.id, false);
        }}>
          <Text style={{ color: c.accent, fontWeight: '700' }}>Show {group.title}</Text>
        </Pressable>
      </View> : null}
      {sections.map((section) => <View key={section.key} testID={`navigator-section-${section.key}`} style={styles.section} onLayout={sectionLayout(section.key)}>
        {section.title ? <Text accessibilityRole="header" style={[styles.sectionTitle, { color: c.accent }]}>{section.title.toUpperCase()}</Text> : null}
        {chunksOf(section.nodes).map((chunk, i) => chunk.kind === 'grid' ? grid(chunk.nodes, `${section.key}-${i}`, section.key) : row(chunk.node, section.key, section.next))}
      </View>)}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  panel: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingLeft: 12, paddingRight: 4 },
  title: { flex: 1, fontSize: 21, fontWeight: '700', paddingHorizontal: 6 },
  iconButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  destinations: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: 8 },
  destination: { justifyContent: 'center', paddingHorizontal: 12, minHeight: 44 },
  crumbs: { fontSize: 13, paddingHorizontal: 18, paddingBottom: 6 },
  switches: { marginHorizontal: 14, marginBottom: 8, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 6 },
  switchLabel: { fontSize: 16, fontWeight: '700' },
  body: { flex: 1 },
  content: { paddingHorizontal: 8, paddingBottom: 24 },
  section: { paddingTop: 6 },
  sectionTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 1, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  summary: { borderWidth: StyleSheet.hairlineWidth, marginHorizontal: 4, marginVertical: 4 },
  icon: { fontSize: 18 },
  number: { minWidth: 26, textAlign: 'right', fontSize: 14 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 17 },
  bold: { fontWeight: '700' },
  now: { fontSize: 13, fontWeight: '700' },
  meta: { fontSize: 13 },
  tag: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  chevron: { fontSize: 24, paddingLeft: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 4, paddingVertical: 6 },
  cell: { width: '18%', minHeight: 48, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  cellText: { fontSize: 16, fontWeight: '700' },
  status: { padding: 14 },
});
