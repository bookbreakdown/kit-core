import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Btn, SignInFlow, Txt, useAuth } from '@libraryofages/auth';
import { usePlayerOptional } from '@libraryofages/player';
import type { OfferBlock } from './content';
import { findNode, indexTree } from '@libraryofages/kit-core';
import { useNavigator } from './navigator/NavigatorProvider';
import { useContinuousPlayback } from './navigator/ContinuousPlayback';
import { useListenResume } from './listen/ListenButton';
import { NarrationOffer } from './NarrationOffer';
import { useShell } from './context';
import type { UnlockIntent } from './webReader';

/**
 * Render the offer the content API chose for this route. Native checkout uses the matched
 * catalogue offer and the platform store. The store sheet presents its localized price.
 */
export function OfferCard({ offer, onDismiss, onSignIn, reason }: { reason?: UnlockIntent; offer: OfferBlock | null; onDismiss?: () => void; onSignIn?: () => void }) {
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
      {s.purchase && offer.cta ? <Btn label={offer.cta} onPress={() => s.purchase?.(offer, reason)} testID="shell-offer-buy" /> : null}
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

export function OfferSheet({ offer, onClose, summaryTitle }: { summaryTitle?: string; offer: { block: OfferBlock | null; key: string | null } | null; onClose(): void }) {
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
  const fullScreen = s.hostPlatform !== 'web' && !!offer.block && fullOffer(s.config.key, offer.key);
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
          {signingIn && auth.status !== 'signed-in' ? <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 24 + s.insets.top, paddingBottom: 24 + s.insets.bottom }}
            keyboardShouldPersistTaps="handled">{contents}</ScrollView> :
            <ReaderOffer summaryTitle={summaryTitle} block={offer.block!} onClose={close} onSignIn={() => setSigningIn(true)} />}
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

/** The two offers with a page of their own (`NarrationOffer`). */
export const fullOffer = (app: string, key: string | null): boolean =>
  (app === 'ethiopiancanon' && key === 'ec-unlock') || (app === 'aquinas' && key === 'catalogue:aquinas');

/** A locked page's offer, under the reader's own header: the phones' offer page without its title row. */
export function LockedOffer({ block, title, summary, onClose }: { block: OfferBlock; title: string; summary: boolean; onClose(): void }) {
  const s = useShell();
  return <ReaderOffer block={block} {...(summary ? { summaryTitle: title } : { subject: title })} inPage onClose={onClose}
    onSignIn={() => s.navigate({ name: 'tab', tab: 'account' })} />;
}

function ReaderOffer({ block, onClose, onSignIn, summaryTitle, subject, inPage = false }: {
  summaryTitle?: string; subject?: string; inPage?: boolean; block: OfferBlock; onClose(): void; onSignIn(): void;
}) {
  const s = useShell();
  const auth = useAuth();
  const nav = useNavigator();
  const playback = useContinuousPlayback();
  const resume = useListenResume();
  const player = usePlayerOptional();
  const [sampleError, setSampleError] = useState(false);
  const billing = s.billing;
  const matched = billing?.offer && (billing.offer.key === block.key ||
    (!!block.product_key && billing.offer.product_key === block.product_key));
  const guest = auth.status !== 'signed-in';
  const signIn = () => { auth.openAuth('Sign in to buy or restore purchases.'); onSignIn(); };
  const purchase = matched && billing?.buy
    ? { testID: 'shell-store-buy', label: guest ? 'Sign in to unlock' : billing.buyLabel, press: guest ? signIn : billing.buy }
    : s.purchase && block.cta ? { testID: 'shell-offer-buy', label: block.cta, press: () => s.purchase?.(block, inPage ? 'read' : undefined) } : undefined;
  const workId = s.route.name === 'read' ? s.route.workId : null;
  const aquinas = s.config.key === 'aquinas';
  const tree = nav?.tree;
  const question = aquinas && tree ? findNode(tree, 'I.2') : null;
  const loadNode = nav?.loadNode;
  useEffect(() => {
    if (question && !question.children && loadNode) void loadNode(question.id).catch(() => setSampleError(true));
  }, [question, loadNode]);
  const article = question?.children?.find(n => n.id === 'I.2.3' && n.playable !== false && n.listen?.state === 'free');
  const current = aquinas && tree && s.route.name === 'read' && s.route.unit ? findNode(tree, s.route.unit) : null;
  const openings = !aquinas && nav?.tree ? indexTree(nav.tree).leaves.filter(n => n.kind === 'chapter' && !n.refId &&
    n.target?.chapterIndex === 0 && n.playable !== false && n.listen?.state === 'free') : undefined;
  const opening = aquinas ? article : openings?.find(n => n.target?.workId === workId) ?? openings?.find(n => n.target?.workId === 'bk_genesis');
  const sample = opening && playback ? {
    testID: 'offer-sample', label: aquinas ? '▶   Free sample · Whether God exists?' : `▶   Listen to ${opening.displayTitle} free`,
    press: async () => {
      setSampleError(false);
      resume?.forget();
      if (await playback.play(opening, { follow: true })) {
        player?.setExpanded(false);
        // A locked summary is itself the route. Starting the sample already left it.
        if (!summaryTitle && !inPage) onClose();
      } else setSampleError(true);
    },
  } : undefined;
  const notice = sampleError ? 'Could not start the sample. Please try again.' : billing?.notice?.text ??
    (billing?.owned ? 'Already unlocked on this account.' : !purchase ? 'Purchases are currently unavailable.' : undefined);
  return <NarrationOffer aquinas={aquinas} context={subject ?? current?.displayTitle} inPage={inPage} freeOpenings={openings?.some(n => n.target?.workId === 'bk_exodus')} summaryTitle={summaryTitle} artwork={s.consumerArtwork} insets={s.insets} price={aquinas ? (matched ? billing?.offer?.price_label : null) : block.price_label}
    purchase={purchase} sample={sample} onClose={onClose} busy={!!billing?.busy || !!playback?.loading} notice={notice}
    retry={billing?.retry ? { testID: 'offer-retry', label: 'Retry store setup', press: billing.retry } : undefined}
    restore={billing?.restore ? { testID: 'shell-store-restore', label: 'Restore purchases', press: guest ? signIn : billing.restore } : undefined} />;
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  fullScreen: { flex: 1 },
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '80%', borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: StyleSheet.hairlineWidth },
});
