import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Theme } from '@libraryofages/kit-core';
import { BROWSER_FOOTER_HEIGHT, BROWSER_TEXT_WIDTH } from './browser';
import { FOOTER_HEIGHT, chromeColors } from './styles';

export type FooterMode = 0 | 1 | 2;

export interface FooterProps {
  theme: Theme;
  /** Left side: time left in book, time left in chapter, or page in chapter (tap cycles). */
  text: string;
  /** Right side, always shown: percent through the book. */
  percent: string;
  bottomInset?: number;
  onCycle(): void;
}

/** The immersive one-line footer, laid out as Kindle's: "4 hrs 28 mins left in book" on the left, "1%" on the right. */
export function Footer({ theme, text, percent, bottomInset = 0, onCycle }: FooterProps) {
  const c = chromeColors(theme);
  return (
    <Pressable onPress={onCycle} style={[styles.footer, { bottom: bottomInset }]} testID="reader-footer" accessibilityRole="button">
      <Text style={[styles.text, { color: c.muted }]} numberOfLines={1} testID="reader-footer-text">{text}</Text>
      <Text style={[styles.text, { color: c.muted }]} testID="reader-footer-percent">{percent}</Text>
    </Pressable>
  );
}

export interface PageButtons { onPrevious: (() => void) | null; onNext: (() => void) | null; previousLabel?: string }

/**
 * The footer on a website: Previous and Next on either side of the same line (null: nothing on that side).
 * `previousLabel` names what Previous opens when that is another document.
 */
export function BrowserFooter({ theme, text, percent, bottomInset = 0, onCycle, onPrevious, onNext, previousLabel = 'Previous page' }: FooterProps & PageButtons) {
  const c = chromeColors(theme);
  const button = (label: string, name: string, press: (() => void) | null, testID: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ disabled: !press }} disabled={!press}
      onPress={press ?? undefined} testID={testID} style={[styles.page, !press && styles.off]}>
      <Text style={[styles.pageText, { color: c.text }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.browser, { bottom: bottomInset, borderTopColor: c.border }]} testID="reader-browser-footer">
      <View style={styles.row}>
        {button('‹ Previous', previousLabel, onPrevious, 'reader-previous')}
        <Pressable onPress={onCycle} style={styles.place} testID="reader-footer" accessibilityRole="button">
          <Text style={[styles.text, styles.left, { color: c.muted }]} numberOfLines={1} testID="reader-footer-text">{text}</Text>
          <Text style={[styles.text, { color: c.muted }]} testID="reader-footer-percent">{percent}</Text>
        </Pressable>
        {button('Next ›', 'Next page', onNext, 'reader-next')}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { position: 'absolute', left: 0, right: 0, height: FOOTER_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  text: { fontSize: 12 },
  browser: { position: 'absolute', left: 0, right: 0, height: BROWSER_FOOTER_HEIGHT, borderTopWidth: StyleSheet.hairlineWidth },
  row: { flex: 1, width: '100%', maxWidth: BROWSER_TEXT_WIDTH, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 8 },
  page: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
  off: { opacity: 0.3 },
  pageText: { fontSize: 14, fontWeight: '600' },
  place: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  left: { flexShrink: 1 },
});
