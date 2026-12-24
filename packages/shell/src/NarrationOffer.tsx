import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

const walnut = '#442820';
const pine = '#102f28';
const gold = '#f4c977';
const paper = '#fff9ed';
const ink = '#173a31';
const muted = '#53665d';
const serif = Platform.OS === 'ios' ? 'Georgia' : 'serif';
const facts = [['100+', 'hours of audio'], ['1,900+', 'narrated chapters'], ['80+', 'summaries']];
const bars = [6, 13, 20, 10, 27, 36, 17, 9, 23, 30, 15, 8, 18, 12, 5];

function SoundWave() {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" {...(Platform.OS === 'web' ? { 'aria-hidden': true } : {})} style={styles.wave}>
    {bars.map((height, i) => <View key={i} style={{ height, width: 2, borderRadius: 2, backgroundColor: gold }} />)}
  </View>;
}

type Action = { label: string; press(): void; testID: string };

export function NarrationInvitation({ title, aquinas, shortTitle, locked, free, resume, play, busy, onPress, testID }: {
  /** The recording is ready and only waits for a tap. */
  play?: boolean;
  title: string; aquinas?: boolean; shortTitle?: string; locked: boolean; free: boolean; resume?: boolean; busy: boolean; onPress(): void; testID?: string;
}) {
  const { width } = useWindowDimensions();
  const verb = play ? 'Play' : resume ? 'Resume' : 'Listen to';
  const badge = locked ? 'Unlock' : free && !resume && !play ? 'Free' : null;
  return <Pressable accessibilityRole="button" accessibilityLabel={Platform.OS === 'web' ? undefined : `${verb} ${title}${badge ? '. ' + badge : ''}`} accessibilityState={{ busy }}
    disabled={busy} testID={testID} onPress={onPress} style={({ pressed }) => [styles.invitation, aquinas && { backgroundColor: walnut }, pressed && { backgroundColor: aquinas ? '#654031' : '#245143' }]}>
    <View style={styles.play} {...(Platform.OS === 'web' ? { 'aria-hidden': true } : {})}><Text style={{ color: aquinas ? walnut : pine, fontSize: 16 }}>▶</Text></View>
    <Text style={styles.invitationTitle} numberOfLines={2}>{busy ? 'Opening…' : <>{verb} <Text testID={`${testID}-subtitle`}>{shortTitle ?? title}</Text></>}</Text>
    {badge ? <Text style={styles.invitationHint}>{badge}</Text> : null}
    {width >= 375 && (shortTitle ?? title).length < 17 ? <SoundWave /> : null}
  </Pressable>;
}

export function NarrationOffer({ aquinas, context, freeOpenings, summaryTitle, artwork, insets, price, purchase, restore, sample, retry, busy, notice, onClose, inPage = false }: {
  /** Under a page's own header: no title row, and a readable width on a wide window. */
  inPage?: boolean;
  aquinas?: boolean; context?: string; freeOpenings?: boolean; summaryTitle?: string; artwork?: string; insets: { top: number; bottom: number }; price?: string | null;
  purchase?: Action; restore?: Action; sample?: Action; retry?: Action; busy: boolean;
  notice?: string; onClose(): void;
}) {
  const { width, height, fontScale } = useWindowDimensions();
  const side = inPage && width > 760 ? { paddingHorizontal: (width - 720) / 2 } : null;
  const accent = aquinas ? walnut : pine;
  const figures = aquinas ? [['250+', 'hours of audio'], ['3,000+', 'Summa articles'], ['600+', 'questions']] : facts;
  const narrow = width < 375 || fontScale > 1.2;
  const primary = purchase ?? retry ?? sample;
  const secondary = purchase || retry ? sample : undefined;
  const compact = height < 620 || fontScale > 1.3;
  const footer = <View style={[styles.footer, { backgroundColor: accent, paddingBottom: Math.max(8, insets.bottom) }, side]}>
    <View style={styles.center}>
      <Text style={styles.terms}>One-time unlock{price ? `  ·  ${price}` : ''}</Text>
      <Text style={styles.caption}>No subscription</Text>
    </View>
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}
    {primary ? <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ busy, disabled: busy }}
      onPress={primary.press} testID={primary.testID} style={({ pressed }) => [styles.cta, (busy || pressed) && { opacity: 0.75 }]}>
      <Text style={[styles.ctaText, { color: accent }]}>{busy ? 'Opening…' : primary.label}</Text>
    </Pressable> : null}
    <View style={styles.links}>
      <Pressable accessibilityRole="button" testID="shell-offer-dismiss" onPress={onClose} style={styles.link}>
        <Text style={styles.linkText}>{aquinas ? 'Back to reading' : 'Keep reading free'}</Text>
      </Pressable>
      {restore ? <Pressable accessibilityRole="button" disabled={busy} testID={restore.testID} onPress={restore.press} style={styles.link}>
        <Text style={styles.linkText}>{restore.label}</Text>
      </Pressable> : null}
    </View>
  </View>;
  return <View style={styles.screen} testID={aquinas ? 'shell-offer-catalogue:aquinas' : 'shell-offer-ec-unlock'}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, backgroundColor: paper }} testID="unlock-scroll">
      <View style={[styles.hero, { backgroundColor: accent, paddingTop: inPage ? 4 : insets.top + 4 }, side]}>
        {inPage ? null : <View style={styles.header}>
          <Text style={styles.brand}>{aquinas ? 'LEARN THOMAS AQUINAS' : 'THE ETHIOPIAN BIBLE'}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close offer" onPress={onClose} style={styles.close}>
            <Text style={{ color: paper, fontSize: 26 }}>×</Text>
          </Pressable>
        </View>}
        <View style={styles.composition}>
          <View style={{ flex: 1, gap: 14 }}>
            <Text accessibilityRole="header" style={[styles.headline, narrow && { fontSize: 31 }]}>{aquinas ? 'Hear the\nSumma' : 'Hear the\nScriptures'}{'\n'}<Text style={styles.italic}>{aquinas ? 'read aloud.' : 'come alive.'}</Text></Text>
            <View style={styles.ornament}><View style={styles.rule}/><View style={styles.diamond}/><View style={styles.rule}/></View>
          </View>
          {artwork && fontScale <= 1.4 ? <View style={[styles.frame, { width: narrow ? '32%' : '37%' }]}>
            <Image source={{ uri: artwork }} resizeMode="cover" style={styles.art} accessible={false} />
          </View> : null}
        </View>
        <View style={[styles.facts, aquinas && { borderColor: '#996c50' }]}>
          {figures.map(([value, label], i) => <View key={label} style={[styles.stat, i > 0 && styles.divider, aquinas && { borderColor: '#996c50' }]}>
            <Text style={[styles.value, narrow && { fontSize: 24 }]}>{value}</Text>
            <Text style={styles.factLabel}>{label}</Text>
          </View>)}
        </View>
      </View>
      <View style={[styles.benefits, side]}>
        <Text style={styles.kicker}>{summaryTitle ? 'UNLOCK THIS SUMMARY' : 'INCLUDED WITH YOUR UNLOCK'}</Text>
        {summaryTitle ? <Text style={{ color: ink, fontFamily: serif, fontSize: 23 }}>{summaryTitle}</Text> : null}
        {context ? <Text style={{ color: walnut, fontFamily: serif, fontSize: 19 }}>{context}</Text> : null}
        {(aquinas ? [
          ['Listen to the complete Summa', 'Follow each article with highlighted text.'],
          ['Study with guidance', 'Explore study notes and the full course library.'],
          ['Make time for reflection', 'Revisit previous lessons and devotionals with narration.'],
        ] : [
          ['Listen as you read', 'Follow the highlighted words.'],
          ['Explore the books', 'Start with a narrated summary.'],
          ['Study the passage', 'See study notes beside the text.'],
        ]).map(([title, line]) => <View key={title} style={styles.benefit}>
          <View style={styles.check}><Text style={{ color: ink, fontWeight: 'bold' }}>✓</Text></View>
          <View style={{ flex: 1, gap: 2 }}><Text style={styles.benefitTitle}>{title}</Text><Text style={styles.description}>{line}</Text></View>
        </View>)}
        <View style={styles.free}>
          <Text style={styles.freeTitle}>Free</Text>
          <Text style={[styles.description, { flex: 1 }]}>{aquinas ? 'Read and listen to today’s lesson and devotional. Read the Summa and take How to Read the Summa.' : <>Read public-domain Scripture. {freeOpenings ? 'Listen to all of Genesis and the first chapter of every narrated book.' : 'Listen to Genesis free.'} Summaries require an unlock.</>}</Text>
        </View>
        {secondary ? <Pressable accessibilityRole="button" disabled={busy} testID={secondary.testID} onPress={secondary.press} style={styles.link}>
          <Text style={[styles.linkText, { color: ink, fontWeight: '700' }]}>{secondary.label}</Text>
        </Pressable> : null}
      </View>
      {compact ? footer : null}
    </ScrollView>
    {!compact ? footer : null}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: pine },
  invitation: { minHeight: 48, paddingHorizontal: 14, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: pine },
  play: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', paddingLeft: 3, backgroundColor: gold },
  invitationTitle: { flex: 1, color: paper, fontWeight: '700', fontSize: 16 },
  invitationHint: { fontSize: 12, fontWeight: '700', letterSpacing: 0.7, textTransform: 'uppercase', color: gold },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2, opacity: 0.8 },
  hero: { backgroundColor: pine, paddingHorizontal: 20, paddingBottom: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { color: gold, letterSpacing: 2.2, fontSize: 11, fontWeight: '700', flexShrink: 1 },
  close: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
  composition: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingTop: 8, paddingBottom: 19, paddingRight: 4 },
  headline: { fontFamily: serif, fontSize: 36, color: paper, letterSpacing: -0.8 },
  italic: { color: gold, fontStyle: 'italic' },
  ornament: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  rule: { width: 38, height: 1, backgroundColor: '#987e49' },
  diamond: { width: 6, height: 6, backgroundColor: gold, transform: [{ rotate: '45deg' }] },
  frame: { maxWidth: 150, padding: 4, borderWidth: 1, borderColor: gold, backgroundColor: '#694525', transform: [{ rotate: '4deg' }], elevation: 6 },
  art: { width: '100%', aspectRatio: 454 / 624 },
  facts: { flexDirection: 'row', paddingTop: 16, borderTopWidth: 1, borderColor: '#496252' },
  stat: { alignItems: 'center', flex: 1, gap: 3, paddingHorizontal: 4 },
  divider: { borderLeftWidth: 1, borderColor: '#496252' },
  value: { color: gold, fontFamily: serif, fontSize: 28, fontWeight: 'bold' },
  factLabel: { color: paper, fontSize: 12, textAlign: 'center' },
  benefits: { flexGrow: 1, paddingHorizontal: 22, paddingVertical: 17, gap: 13 },
  kicker: { color: '#80541c', fontWeight: '700', letterSpacing: 1.7, fontSize: 11 },
  benefit: { flexDirection: 'row', gap: 12 },
  check: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ede1bf' },
  benefitTitle: { color: ink, fontSize: 17, fontWeight: '700' },
  description: { color: muted, fontSize: 14, lineHeight: 20 },
  free: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, borderTopWidth: 1, borderColor: '#dfd5be', paddingTop: 14 },
  freeTitle: { color: ink, fontWeight: '700', fontSize: 14, lineHeight: 20 },
  footer: { paddingTop: 16, paddingHorizontal: 20, backgroundColor: pine, gap: 6 },
  center: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 4, marginBottom: 5 },
  terms: { color: paper, fontSize: 16, fontWeight: '700' },
  caption: { color: '#d7e5d9', fontSize: 13 },
  cta: { minHeight: 54, alignItems: 'center', justifyContent: 'center', padding: 10, borderRadius: 14, backgroundColor: gold },
  ctaText: { color: pine, fontWeight: '700', fontSize: 17, textAlign: 'center' },
  links: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', columnGap: 20 },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: paper, fontSize: 14 },
  notice: { color: '#f9db9a', fontSize: 13, textAlign: 'center', paddingBottom: 4 },
});
