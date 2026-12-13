import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * The host's notice, floated just above the controls of the mini or full player. The wrapper is `box-none` so only the
 * notice's own content can take touches; everything around it stays tappable. Renders nothing when there is no notice.
 */
export function PlayerNotice({ notice, testID }: { notice: ReactNode; testID: string }) {
  if (notice === null || notice === undefined || notice === false) return null;
  return (
    <View pointerEvents="box-none" style={styles.wrap} testID={testID}>
      {notice}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: '100%', marginBottom: 6, alignItems: 'center', zIndex: 10 },
});
