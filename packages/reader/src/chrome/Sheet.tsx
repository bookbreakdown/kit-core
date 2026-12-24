import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Theme } from '@libraryofages/kit-core';
import { BROWSER_TEXT_WIDTH, useBrowser, useDialogFocus, webProps } from './browser';
import { chromeColors } from './styles';

/**
 * A bottom sheet drawn inside the reader (no Modal so it works identically under test and on web). On a website it is a
 * dialog named `title`, with a Close button when it has no header of its own.
 */
export function Sheet({ theme, testID, onClose, children, header, title, closeLabel = 'Close', bottomInset = 0 }: { theme: Theme; testID: string; onClose(): void; children: ReactNode; header?: ReactNode; title?: string; closeLabel?: string; bottomInset?: number }) {
  const c = chromeColors(theme);
  const browser = useBrowser();
  const dialog = useDialogFocus(browser, onClose);
  return (
    <View style={StyleSheet.absoluteFill} testID={testID}>
      <Pressable style={[styles.scrim, !!header && { backgroundColor: c.text, opacity: 0.18 }]} onPress={onClose} testID={`${testID}-scrim`} accessibilityRole="button"
        {...(browser ? webProps({ accessibilityRole: undefined, tabIndex: -1, 'aria-hidden': true }) : {})} />
      <View ref={dialog} style={[styles.sheet, browser && styles.browser, { backgroundColor: c.bar, borderTopColor: c.border }]}
        {...(browser ? webProps({ role: 'dialog', 'aria-modal': true, 'aria-label': title, tabIndex: -1, testID: `${testID}-dialog` }) : {})}>
        {header ?? (browser ? <View style={styles.heading}>
          <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} testID={`${testID}-close`} style={styles.close}>
            <Text style={{ color: c.accent, fontSize: 15, fontWeight: '700' }}>{closeLabel}  ×</Text>
          </Pressable>
        </View> : null)}
        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={[styles.content, { paddingBottom: 16 + bottomInset }]}>{children}</ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1 },
  sheet: { maxHeight: '70%', borderTopLeftRadius: 16, borderTopRightRadius: 16, borderTopWidth: StyleSheet.hairlineWidth },
  content: { padding: 16, gap: 12 },
  browser: { width: '100%', maxWidth: BROWSER_TEXT_WIDTH, alignSelf: 'center', outlineWidth: 0 },
  heading: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 4 },
  title: { flex: 1, fontSize: 16, fontWeight: '600' },
  close: { padding: 12, minHeight: 44, justifyContent: 'center' },
});
