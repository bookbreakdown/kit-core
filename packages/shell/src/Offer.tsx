import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Btn, SignInFlow, Txt, useAuth } from '@libraryofages/auth';
import { usePlayerOptional } from '@libraryofages/player';
import type { OfferBlock } from './content';
import { useShell } from './context';

/**
 * Render the offer the content API chose for this route. Native checkout uses the matched
 * catalogue offer and the platform store. The store sheet presents its localized price.
 */
export function OfferCard({ offer, onDismiss, onSignIn }: { offer: OfferBlock | null; onDismiss?: () => void; onSignIn?: () => void }) {
  const s = useShell();
  const billing = s.billing;
  const nativeOffer = offer && billing?.offer && (
    offer.key === billing.offer.key || offer.product_key === billing.offer.product_key
  ) ? billing.offer : null;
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
      <Txt>{nativeOffer?.body ?? offer.body}</Txt>
      {offer.endorsement ? <Txt variant="muted">{offer.endorsement}</Txt> : null}
      {nativeOffer ? <StoreButtons purchaseOnly={!!onDismiss} onSignIn={onSignIn} /> : null}
      {s.purchase && offer.cta ? <Btn label={offer.cta} onPress={() => s.purchase?.(offer)} testID="shell-offer-buy" /> : null}
      {onDismiss ? <Btn label={offer.dismiss || 'Not now'} variant="ghost" onPress={onDismiss} testID="shell-offer-dismiss" /> : null}
    </View>
  );
}

/** Account is the permanent place to buy and restore, including after the store sheet closes. */
export function AccountStore() {
  const { billing } = useShell();
  if (!billing) return null;
  return billing.offer && !billing.owned
    ? <OfferCard offer={billing.offer} />
    : <StoreButtons />;
}

function StoreButtons({ purchaseOnly = false, onSignIn }: { purchaseOnly?: boolean; onSignIn?: () => void }) {
  const s = useShell();
  const auth = useAuth();
  const billing = s.billing;
  if (!billing) return null;
  const signIn = () => {
    auth.openAuth('Sign in to buy or restore purchases.');
    onSignIn?.();
  };
  const guest = auth.status !== 'signed-in';
  return (
    <View style={styles.card}>
      {billing.buy ? <Btn label={guest ? 'Sign in to buy' : billing.buyLabel} disabled={billing.busy}
        onPress={guest ? signIn : billing.buy} testID="shell-store-buy" /> : null}
      {!purchaseOnly && billing.restore ? <Btn label="Restore purchases" variant="secondary" disabled={billing.busy}
        onPress={guest ? signIn : billing.restore} testID="shell-store-restore" /> : null}
      {billing.busy ? <Txt variant="muted">Checking with your store…</Txt> : null}
      {billing.notice ? <Txt variant={billing.notice.error ? 'error' : 'body'} testID="shell-store-message">{billing.notice.text}</Txt> : null}
      {billing.retry ? <Btn label="Retry store setup" variant="secondary" onPress={billing.retry} /> : null}
    </View>
  );
}

export function OfferSheet({ offer, onClose }: { offer: { block: OfferBlock | null; key: string | null } | null; onClose(): void }) {
  const s = useShell();
  const player = usePlayerOptional();
  const auth = useAuth();
  const [signingIn, setSigningIn] = useState(false);
  const c = s.theme.colors;
  if (!offer) return null;
  const close = () => {
    if (signingIn && auth.status !== 'signed-in') auth.closeAuth();
    setSigningIn(false);
    player?.dismissOffer();
    onClose();
  };
  const fullScreen = s.hostPlatform !== 'web' && s.config.key === 'ethiopiancanon' && offer.key === 'ec-unlock' && !!offer.block;
  const contents = signingIn && auth.status !== 'signed-in' ? (
    <View style={styles.card}>
      <SignInFlow kv={s.kv} onSignedIn={() => setSigningIn(false)} />
      <Btn label="Close" variant="ghost" onPress={close} />
    </View>
  ) : <OfferCard offer={offer.block} onDismiss={close} onSignIn={() => setSigningIn(true)} />;
  if (fullScreen) {
    return (
      <Modal animationType="slide" presentationStyle="fullScreen" visible onRequestClose={close}>
        <View style={[styles.fullScreen, { backgroundColor: c.surface }]} testID="shell-offer-full-screen">
          <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 24 + s.insets.top, paddingBottom: 24 + s.insets.bottom, gap: 24 }}
            keyboardShouldPersistTaps="handled">
            {!(signingIn && auth.status !== 'signed-in') ? <View style={styles.card}>
              <Txt variant="heading">Free and included with unlock</Txt>
              <Txt variant="label">Free</Txt>
              <Txt>Read every public-domain Bible text. Genesis, including its summary and narration, is free in full.</Txt>
              <Txt variant="label">One-time unlock</Txt>
              <Txt>Get the other book summaries, Clear Text Editions narration, and study notes.</Txt>
            </View> : null}
            {contents}
          </ScrollView>
        </View>
      </Modal>
    );
  }
  return (
    <Modal transparent animationType="fade" visible onRequestClose={close}>
      <Pressable style={[styles.backdrop, c.scrim ? { backgroundColor: c.scrim } : null]} onPress={close} testID="shell-offer-backdrop">
        <Pressable style={[styles.sheet, { backgroundColor: c.raised ?? c.surface, borderColor: c.border }]} onPress={() => {}}>
          <ScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
            {contents}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  fullScreen: { flex: 1 },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '80%', borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: StyleSheet.hairlineWidth },
});
