import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Btn, Txt } from '@libraryofages/auth';
import { usePlayerOptional } from '@libraryofages/player';
import type { OfferBlock } from './content';
import { useShell } from './context';

/**
 * The server's offer block, shown as given (eyebrow, title, body, call to action, "not now"). The shell adds no words
 * and makes no decision: the server said an offer is due (a locked note, a preview's end). A buy button appears only
 * when the vertical sells something and the host has a purchase step; otherwise the offer still explains, and
 * "Not now" closes it.
 */
export function OfferCard({ offer, onDismiss }: { offer: OfferBlock | null; onDismiss?: () => void }) {
  const s = useShell();
  if (!offer) {
    return (
      <View style={styles.card} testID="shell-offer-missing">
        <Txt variant="muted">This part is not included yet.</Txt>
        {onDismiss ? <Btn label="Close" variant="ghost" onPress={onDismiss} testID="shell-offer-dismiss" /> : null}
      </View>
    );
  }
  return (
    <View style={styles.card} testID={`shell-offer-${offer.key}`}>
      {offer.eyebrow ? <Txt variant="label">{offer.eyebrow}</Txt> : null}
      <Txt variant="heading">{offer.title}</Txt>
      <Txt>{offer.body}</Txt>
      {offer.endorsement ? <Txt variant="muted">{offer.endorsement}</Txt> : null}
      {s.purchase && offer.cta ? <Btn label={offer.cta} onPress={() => s.purchase?.(offer)} testID="shell-offer-buy" /> : null}
      {onDismiss ? <Btn label={offer.dismiss || 'Not now'} variant="ghost" onPress={onDismiss} testID="shell-offer-dismiss" /> : null}
    </View>
  );
}

export function OfferSheet({ offer, onClose }: { offer: { block: OfferBlock | null; key: string | null } | null; onClose(): void }) {
  const s = useShell();
  const player = usePlayerOptional();
  const c = s.theme.colors;
  if (!offer) return null;
  const close = () => { player?.dismissOffer(); onClose(); };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={close}>
      <Pressable style={[styles.backdrop, c.scrim ? { backgroundColor: c.scrim } : null]} onPress={close} testID="shell-offer-backdrop">
        <Pressable style={[styles.sheet, { backgroundColor: c.raised ?? c.surface, borderColor: c.border }]} onPress={() => {}}>
          <ScrollView contentContainerStyle={{ padding: 20 }}><OfferCard offer={offer.block} onDismiss={close} /></ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '80%', borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: StyleSheet.hairlineWidth },
});
