import { Pressable, StyleSheet, Text } from 'react-native';
import type { Theme } from '@libraryofages/kit-core';
import { chromeColors } from './styles';

/** Read-along: shown while the reader has turned away from the narration; pressing it resumes following. */
export function BackToNarration({ theme, label, bottom, onPress }: { theme: Theme; label: string; bottom: number; onPress(): void }) {
  const c = chromeColors(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID="reader-back-to-narration"
      style={[styles.button, { bottom, backgroundColor: c.bar, borderColor: c.border }]}
    >
      <Text style={[styles.text, { color: c.text }]}>{`↓ ${label}`}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 18, paddingVertical: 10, minHeight: 44, justifyContent: 'center', borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, elevation: 3 },
  text: { fontWeight: '600' },
});
