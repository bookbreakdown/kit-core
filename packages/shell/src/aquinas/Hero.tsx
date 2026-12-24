import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { findNode } from '@libraryofages/kit-core';
import { usePlayerOptional } from '@libraryofages/player';
import { useShell } from '../context';
import { useListenAction, type ListenTarget } from '../listen/ListenButton';
import { useContinuousPlayback } from '../navigator/ContinuousPlayback';
import { useNavigator } from '../navigator/NavigatorProvider';
import { parseRoute } from '../route';
import { linkKeyboard, useConsumerLink } from '../ConsumerUI';
import { useSerif } from './serif';

const SUMMA = 'bk_summa-theologiae';
/** The first free article (Part I, Questions 1-3 are the free sample), for a start before the tree has answered. */
const OPENING: ListenTarget = { kind: 'edition', workId: SUMMA, editionId: 'ed_summa-theologiae-1920', unit: 'I.1.1' };
/** The Crivelli portrait's shape (height over width), and where the band starts in it: just above the head. */
const ART_RATIO = 1060 / 707;
const ART_TOP = 0.14;

function Headphones({ color }: { color: string }) {
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.headphones}>
    <View style={[styles.band, { borderColor: color }]} />
    <View style={[styles.ear, { left: 0, backgroundColor: color }]} />
    <View style={[styles.ear, { right: 0, backgroundColor: color }]} />
  </View>;
}

/**
 * The approved web hero (ConsumerHome) on a phone, from the same config and artwork, with listening to the Summa first.
 * It depends on no request: the phone's home always opens with it.
 */
export function Hero({ featured = false }: { featured?: boolean }) {
  const go = useConsumerLink();
  const s = useShell();
  const nav = useNavigator();
  const continuous = useContinuousPlayback();
  const player = usePlayerOptional();
  const serif = useSerif();
  const window = useWindowDimensions();
  const desktop = featured && window.width >= 760;
  const art = s.consumerArtwork;
  const [width, setWidth] = useState(Math.min(window.width, 700) - 36);
  // Returning: the player already holds (or restored) a Summa recording. Anyone else starts at the first article, which
  // is free: the first tap is never the paywall.
  const heard = player?.playlist && player.playlist.ref?.workId === SUMMA ? player.playlist : null;
  const playing = continuous?.nodeId && nav?.tree ? findNode(nav.tree, continuous.nodeId) : null;
  const target: ListenTarget = nav?.active && nav.tree ? { kind: 'node', node: nav.tree.root } : OPENING;
  const action = useListenAction({ target, playingHere: !!heard, follow: true });

  const consumer = s.config.consumer!;
  const { hero, colors } = consumer;
  const words = featured ? undefined : consumer.nativeHome?.listen;
  const listen = action.label ?? (heard ? words?.resume : words?.action) ?? hero.secondary.label;
  const message = action.error ?? action.note;
  const explore = () => {
    if (featured) return go(hero.primary.href);
    const route = parseRoute(hero.primary.href, ['home', ...s.config.shell.tabs]);
    if (route) s.navigate(route);
  };
  // As tall as the web's band on a phone; taller on a wide screen, so the whole head still fits.
  const tall = width * ART_RATIO;
  const height = Math.round(Math.max(featured ? (desktop ? 270 : 210) : 148, Math.min(tall, width * 0.4)));

  return <View testID="consumer-hero" style={[styles.hero, desktop && { flexDirection: 'row' }, { backgroundColor: colors.hero }]}>
    <View style={[styles.introduction, featured && { paddingHorizontal: 20, paddingVertical: 18, gap: 11 }, desktop && { flex: 1.05, justifyContent: 'center' }]}>
      <Text style={[styles.label, { color: colors.gold }]}>{words?.label ?? hero.label}</Text>
      <Text accessibilityRole="header" style={[styles.title, featured && { fontSize: desktop ? 42 : 32, lineHeight: desktop ? 44 : 34 }, { color: colors.ink, fontFamily: serif }]}>{featured ? hero.title : consumer.nativeHome?.title ?? hero.title}</Text>
      <Text style={[styles.copy, { color: colors.ink }]}>{words?.summary ?? hero.summary}</Text>
      {heard ? <Text testID="consumer-hero-resume" style={[styles.resume, { color: colors.gold }]}>{playing?.displayTitle ?? heard.title}</Text> : null}
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" accessibilityLabel={listen} accessibilityState={{ busy: action.busy }}
          testID="consumer-hero-listen" onPress={() => { if (s.sharedBrowserReader) go(hero.secondary.href); else void action.press(); }}
          style={({ pressed }) => [styles.button, styles.primary, desktop && { flexGrow: 0 }, { backgroundColor: colors.gold, borderColor: colors.gold }, pressed && styles.pressed]}>
          <Headphones color={colors.hero} />
          <Text style={[styles.primaryLabel, { color: colors.hero }]}>{listen}</Text>
        </Pressable>
        <Pressable accessibilityRole="link" {...linkKeyboard} accessibilityLabel={hero.primary.label} testID="consumer-hero-primary" onPress={explore}
          style={({ pressed }) => [styles.button, styles.secondary, featured && { flexGrow: 0 }, { borderColor: colors.ink + '55' }, pressed && styles.pressed]}>
          <Text style={[styles.secondaryLabel, { color: colors.ink }]}>{hero.primary.label}</Text>
        </Pressable>
      </View>
      {message ? <Text accessibilityLiveRegion="polite" style={[styles.copy, { color: colors.ink }]}>{message}</Text> : null}
    </View>
    {art ? <View testID="consumer-hero-art" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={[styles.art, desktop ? { flex: 1, minHeight: height } : { height }]}>
      {/* Anchored on the head, not the centre of the painting: a centred crop shows only the habit. */}
      <Image source={{ uri: art }} accessibilityLabel={hero.art.alt} resizeMode="cover"
        style={{ position: 'absolute', left: 0, top: -tall * ART_TOP, width: '100%', height: tall }} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill,
        { experimental_backgroundImage: 'linear-gradient(0deg, #00000088 0%, transparent 38%)' }]} />
      <Text style={styles.credit}>{hero.art.credit}</Text>
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  hero: { borderRadius: 14, overflow: 'hidden' },
  introduction: { gap: 12, paddingHorizontal: 22, paddingVertical: 20 },
  label: { fontSize: 12, lineHeight: 17, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' },
  title: { fontSize: 41, lineHeight: 43, letterSpacing: -1.4 },
  copy: { fontSize: 15, lineHeight: 22 },
  resume: { fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 4 },
  button: { minHeight: 48, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 6, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  primary: { flexGrow: 3, justifyContent: 'center' },
  secondary: { flexGrow: 1, justifyContent: 'center' },
  primaryLabel: { fontSize: 16, fontWeight: '800', flexShrink: 1 },
  secondaryLabel: { fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.66 },
  headphones: { width: 18, height: 16 },
  band: { position: 'absolute', left: 1, right: 1, top: 1, height: 12, borderWidth: 2, borderBottomWidth: 0, borderTopLeftRadius: 9, borderTopRightRadius: 9 },
  ear: { position: 'absolute', bottom: 0, width: 5, height: 8, borderRadius: 2 },
  art: { overflow: 'hidden', justifyContent: 'flex-end', alignItems: 'flex-end' },
  credit: { color: '#fff6e2', backgroundColor: '#20170dbf', fontSize: 10, paddingHorizontal: 7, paddingVertical: 3, margin: 9 },
});
