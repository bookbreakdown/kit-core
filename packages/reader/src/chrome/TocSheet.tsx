import { useMemo, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { bookToc, type BookDocument, type Theme, type TocNode } from '@libraryofages/kit-core';
import { Sheet } from './Sheet';
import { useBrowser, webProps } from './browser';
import { chromeColors } from './styles';

export interface TocSheetProps {
  bottomInset?: number;
  theme: Theme;
  document: BookDocument;
  currentIndex: number;
  backMatterLabel: string;
  /** The panel's name on a website. */
  title?: string;
  closeLabel?: string;
  onPick(index: number): void;
  /** A node that opens at an anchor (Part › Question › Article, a verse) rather than at its chapter's start. */
  onPickAnchor?(path: string): void;
  onClose(): void;
}

/** Below this many nodes every group starts open; above it only the groups holding the current chapter do. */
const OPEN_ALL_UNDER = 80;

const countNodes = (nodes: TocNode[]): number => nodes.reduce((n, x) => n + 1 + countNodes(x.children), 0);
const holds = (node: TocNode, chapter: number): boolean => node.chapterIndex === chapter || node.children.some((c) => holds(c, chapter));

/**
 * The navigation tree (kit-core `bookToc`: the host's tree, else parts › chapters). Groups fold and unfold; the
 * current chapter is marked; back matter sits under a divider. A leaf opens its anchor when it has one.
 */
export function TocSheet({ theme, document, currentIndex, backMatterLabel, onPick, onPickAnchor, onClose, title, closeLabel, bottomInset = 0 }: TocSheetProps) {
  const c = chromeColors(theme);
  const browser = useBrowser();
  const finish = document.finishChapterIndex;
  const tree = useMemo(() => bookToc(document), [document]);
  const [open, setOpen] = useState<Set<string>>(() => {
    const all = countNodes(tree) < OPEN_ALL_UNDER;
    const s = new Set<string>();
    const walk = (nodes: TocNode[]) => nodes.forEach((n) => {
      if (n.children.length && (all || holds(n, currentIndex))) s.add(n.id);
      walk(n.children);
    });
    walk(tree);
    return s;
  });
  const toggle = (id: string) => setOpen((prev) => { const s = new Set(prev); if (s.has(id)) s.delete(id); else s.add(id); return s; });

  const rows: ReactElement[] = [];
  let dividerShown = false;
  const render = (nodes: TocNode[], depth: number) => nodes.forEach((node) => {
    const group = node.children.length > 0;
    if (!dividerShown && finish !== null && !group && node.chapterIndex === finish + 1) {
      dividerShown = true;
      rows.push(
        <View key={`divider-${node.id}`} style={[styles.divider, { borderTopColor: c.border }]} testID="reader-toc-backmatter">
          <Text style={[styles.dividerText, { color: c.muted }]}>{backMatterLabel}</Text>
        </View>,
      );
    }
    const pad = { paddingLeft: depth * 16 };
    if (group) {
      const expanded = open.has(node.id);
      rows.push(
        <Pressable key={node.id} onPress={() => toggle(node.id)} testID={`reader-toc-group-${node.id}`} accessibilityRole="button"
          accessibilityState={{ expanded }} {...(browser ? webProps({ accessibilityState: undefined, 'aria-expanded': expanded }) : {})} style={[styles.item, styles.groupRow, pad]}>
          <Text style={[styles.chevron, { color: c.muted }]}>{expanded ? '▾' : '▸'}</Text>
          <Text style={[styles.groupText, { color: holds(node, currentIndex) ? c.accent : c.text }]} numberOfLines={2}>{node.title}</Text>
        </Pressable>,
      );
      if (expanded) render(node.children, depth + 1);
      return;
    }
    const active = node.chapterIndex === currentIndex;
    const testID = node.id === `ch:${node.chapterIndex}` ? `reader-toc-item-${node.chapterIndex}` : `reader-toc-node-${node.id}`;
    rows.push(
      <Pressable key={node.id} testID={testID} accessibilityRole="button" aria-selected={active} style={[styles.item, pad]}
        {...(browser ? webProps({ 'aria-selected': undefined, 'aria-current': active ? 'true' : undefined }) : {})}
        onPress={() => (node.path && onPickAnchor && node.id !== `ch:${node.chapterIndex}` ? onPickAnchor(node.path) : onPick(node.chapterIndex))}>
        <Text style={[styles.itemText, { color: active ? c.accent : c.text, fontWeight: active ? '700' : '400' }]} numberOfLines={2}>{node.title}</Text>
      </Pressable>,
    );
  });
  render(tree, 0);

  return (
    <Sheet theme={theme} testID="reader-toc" title={title} closeLabel={closeLabel} onClose={onClose} bottomInset={bottomInset}>
      {rows}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  item: { paddingVertical: 10 },
  itemText: { fontSize: 15 },
  groupRow: { flexDirection: 'row', alignItems: 'center' },
  chevron: { width: 18, fontSize: 13 },
  groupText: { flex: 1, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8, paddingTop: 10 },
  dividerText: { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
});
