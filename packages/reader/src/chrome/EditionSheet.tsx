import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Edition, EditionKind, Theme } from '@libraryofages/kit-core';
import { Sheet } from './Sheet';
import { useBrowser, webProps } from './browser';
import { chromeColors } from './styles';

export interface EditionSheetProps {
  theme: Theme;
  editions: Edition[];
  currentId: string | null;
  labels: { close?: string; editions: string; editionKinds: Record<EditionKind, string> };
  onPick(id: string): void;
  onClose(): void;
  bottomInset?: number;
}

/**
 * The work's editions (one-app G3c): texts, summaries and parallel texts, in the order the server gave. Picking one
 * switches the text in place; the reader keeps the place by anchor. Reading needs no audio, so there is no "text only"
 * choice here or anywhere in the reader: audio is the player's Listen.
 */
export function EditionSheet({ theme, editions, currentId, labels, onPick, onClose, bottomInset = 0 }: EditionSheetProps) {
  const c = chromeColors(theme);
  const browser = useBrowser();
  return (
    <Sheet theme={theme} testID="reader-editions" title={labels.editions} closeLabel={labels.close} onClose={onClose} bottomInset={bottomInset}>
      {browser ? null : <Text style={[styles.heading, { color: c.text }]}>{labels.editions}</Text>}
      {editions.map((e) => {
        const active = e.id === currentId;
        return (
          <Pressable key={e.id} onPress={() => onPick(e.id)} testID={`reader-edition-${e.id}`} accessibilityRole="button" accessibilityState={{ selected: active }}
            {...(browser ? webProps({ accessibilityState: undefined, 'aria-pressed': active }) : {})}
            style={[styles.row, { borderColor: active ? c.accent : c.border }]}>
            <View style={styles.text}>
              <Text style={[styles.kind, { color: c.muted }]}>{labels.editionKinds[e.kind]}</Text>
              <Text style={[styles.label, { color: active ? c.accent : c.text, fontWeight: active ? '700' : '500' }]} numberOfLines={2}>{e.label}</Text>
              {e.description ? <Text style={[styles.description, { color: c.muted }]} numberOfLines={2}>{e.description}</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontWeight: '600' },
  row: { borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 10, paddingHorizontal: 12 },
  text: { gap: 2 },
  kind: { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 },
  label: { fontSize: 15 },
  description: { fontSize: 13 },
});
