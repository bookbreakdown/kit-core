import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { bookToc, chapterBlocks, chapterVerses, type BookDocument, type Theme, type TocNode } from '@libraryofages/kit-core';
import { Sheet } from './Sheet';
import { useBrowser, webProps } from './browser';
import { chromeColors } from './styles';

export interface GoToSheetProps {
  theme: Theme;
  document: BookDocument;
  currentIndex: number;
  labels: { close?: string; goTo: string; book: string; chapter: string; verse: string; back: string };
  /** A chapter without verse anchors was picked: open it at its start. */
  onPickChapter(index: number): void;
  onPickAnchor(path: string): void;
  onClose(): void;
  bottomInset?: number;
}

type Step = { kind: 'book' } | { kind: 'chapter'; book: TocNode | null } | { kind: 'verse'; book: TocNode | null; chapter: number };

const chaptersUnder = (node: TocNode): number[] => {
  const out = new Set<number>();
  const walk = (n: TocNode) => { if (!n.children.length) out.add(n.chapterIndex); n.children.forEach(walk); };
  walk(node);
  return [...out].sort((a, b) => a - b);
};

/**
 * "Go to" (Kindle Bible style): book › chapter › verse as grids of numbers. The book step appears only when the
 * navigation tree has groups (books or parts); a chapter's button is its number (the path of its heading when it has
 * one, else its position). Picking a verse opens its anchor; a chapter without verses opens at its start.
 */
export function GoToSheet({ theme, document, currentIndex, labels, onPickChapter, onPickAnchor, onClose, bottomInset = 0 }: GoToSheetProps) {
  const c = chromeColors(theme);
  const browser = useBrowser();
  const tree = useMemo(() => bookToc(document), [document]);
  const books = useMemo(() => tree.filter((n) => n.children.length > 0), [tree]);
  const verses = useMemo(() => chapterVerses(document), [document]);
  const [step, setStep] = useState<Step>(() => (books.length > 1 ? { kind: 'book' } : { kind: 'chapter', book: books.length === 1 ? books[0] : null }));

  const chapterLabel = (i: number) => {
    const path = chapterBlocks(document.chapters[i])[0]?.path;
    return path && !/[:.]/.test(path) ? path : String(i + 1);
  };
  const pickChapter = (book: TocNode | null, i: number) => {
    if (verses[i]?.length) setStep({ kind: 'verse', book, chapter: i });
    else onPickChapter(i);
  };

  const crumbs = [labels.goTo];
  if (step.kind !== 'book' && step.book) crumbs.push(step.book.title);
  if (step.kind === 'verse') crumbs.push(`${labels.chapter} ${chapterLabel(step.chapter)}`);
  const back = step.kind === 'verse' ? () => setStep({ kind: 'chapter', book: step.book })
    : step.kind === 'chapter' && books.length > 1 ? () => setStep({ kind: 'book' }) : null;

  let cells: Array<{ key: string; label: string; active: boolean; onPress(): void; testID: string }> = [];
  let heading = '';
  if (step.kind === 'book') {
    heading = labels.book;
    cells = books.map((b, i) => ({ key: b.id, label: b.title, active: chaptersUnder(b).includes(currentIndex), testID: `reader-goto-book-${i}`,
      onPress: () => setStep({ kind: 'chapter', book: b }) }));
  } else if (step.kind === 'chapter') {
    heading = labels.chapter;
    const list = step.book ? chaptersUnder(step.book) : document.chapters.map((ch) => ch.index);
    cells = list.map((i) => ({ key: `c${i}`, label: chapterLabel(i), active: i === currentIndex, testID: `reader-goto-chapter-${i}`,
      onPress: () => pickChapter(step.book, i) }));
  } else {
    heading = labels.verse;
    cells = (verses[step.chapter] ?? []).map((v) => ({ key: v.path, label: v.label, active: false, testID: `reader-goto-verse-${v.path}`,
      onPress: () => onPickAnchor(v.path) }));
  }
  const wide = step.kind === 'book';

  return (
    <Sheet theme={theme} testID="reader-goto" title={labels.goTo} closeLabel={labels.close} onClose={onClose} bottomInset={bottomInset}>
      <View style={styles.header}>
        {back ? (
          <Pressable onPress={back} testID="reader-goto-back" accessibilityRole="button" accessibilityLabel={labels.back} style={styles.backButton}>
            <Text style={[styles.backText, { color: c.text }]}>‹</Text>
          </Pressable>
        ) : null}
        <Text style={[styles.crumbs, { color: c.muted }]} numberOfLines={1} testID="reader-goto-crumbs">{crumbs.join(' › ')}</Text>
      </View>
      <Text style={[styles.heading, { color: c.text }]} testID="reader-goto-step">{heading}</Text>
      <View style={styles.grid}>
        {cells.map((cell) => (
          <Pressable key={cell.key} onPress={cell.onPress} testID={cell.testID} accessibilityRole="button" aria-selected={cell.active}
            {...(browser ? webProps({ 'aria-selected': undefined, 'aria-current': cell.active ? 'true' : undefined }) : {})}
            style={[wide ? styles.wideCell : styles.cell, { borderColor: cell.active ? c.accent : c.border }]}>
            <Text style={[styles.cellText, { color: cell.active ? c.accent : c.text, fontWeight: cell.active ? '700' : '500' }]} numberOfLines={2}>{cell.label}</Text>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 28 },
  backButton: { width: 32, height: 28, justifyContent: 'center' },
  backText: { fontSize: 24, lineHeight: 26 },
  crumbs: { flex: 1, fontSize: 13 },
  heading: { fontSize: 16, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { width: 52, height: 44, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  wideCell: { minWidth: 140, flexGrow: 1, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  cellText: { fontSize: 15 },
});
