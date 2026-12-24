import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Btn, Txt } from '@libraryofages/auth';
import type { EmailDelivery } from '../content';
import { useShell } from '../context';

/**
 * The devotional's envelope button on the website: the daily email, on or off, in the server's words (the older reader's
 * `ReaderEmailPreference`). `open`: back from the unlock page, where the person was asking for it.
 */
export function DailyEmail({ initial, open = false }: { initial: EmailDelivery; open?: boolean }) {
  const s = useShell();
  const c = s.theme.colors;
  const [now, setNow] = useState(initial);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setNow(initial); }, [initial]);
  useEffect(() => { if (open && initial.state !== 'locked') setShown(true); }, [open, initial.state]);
  const close = () => setShown(false);
  const change = async () => {
    if (!now.action) { close(); s.showOffer(null, 'email'); return; }
    setBusy(true);
    setError(null);
    try { setNow(await s.content.setDailyEmail(now.action.devotional_email)); }
    catch (e) { setError(e instanceof Error && e.message ? e.message : 'Could not change the daily email. Try again.'); }
    finally { setBusy(false); }
  };
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Daily devotional email" onPress={() => setShown(true)} testID="reader-daily-email" style={styles.button}>
      <View {...{ 'aria-hidden': true } as object} style={[styles.envelope, { borderColor: c.accent }]}>
        <View style={[styles.flap, { borderColor: c.accent }]} />
      </View>
    </Pressable>
    <Modal transparent animationType="fade" visible={shown} onRequestClose={close}>
      <Pressable accessible={false} style={[styles.backdrop, c.scrim ? { backgroundColor: c.scrim } : null]} onPress={close} {...{ tabIndex: -1 } as object}>
        <Pressable accessible={false} style={[styles.sheet, { backgroundColor: c.raised ?? c.surface, borderColor: c.border }]} onPress={() => {}} {...{ tabIndex: -1 } as object}>
          <Txt variant="heading">{now.label}</Txt>
          <View accessibilityLiveRegion="polite"><Txt>{now.body}</Txt></View>
          {error ? <View accessibilityRole="alert"><Txt variant="error">{error}</Txt></View> : null}
          <Btn label={now.action?.label ?? 'Unlock daily email'} disabled={busy} onPress={() => { void change(); }} testID="reader-daily-email-change" />
          <Btn label="Done" variant="ghost" onPress={close} testID="reader-daily-email-done" />
        </Pressable>
      </Pressable>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  button: { minWidth: 48, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  envelope: { width: 20, height: 15, borderWidth: 1.5, borderRadius: 2, overflow: 'hidden', alignItems: 'center' },
  flap: { width: 13, height: 13, borderWidth: 1.5, marginTop: -8, transform: [{ rotate: '45deg' }] },
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: '#00000073' },
  sheet: { width: '100%', maxWidth: 448, padding: 24, gap: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
});
