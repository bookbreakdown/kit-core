import {
  Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
  type ImageSourcePropType,
} from 'react-native';
import type { Theme } from '@libraryofages/kit-core';
import type { ConsumerConfig, ConsumerLink } from './consumer';
import { useShell } from './context';

export interface NativeHomePresentation {
  brandLabel: string;
  title: string;
  summary: string;
  primary: ConsumerLink;
  secondary: ConsumerLink;
  sectionTitle: string;
  cards: Array<ConsumerLink & { title: string; summary: string; kind: 'read' | 'course' }>;
  discovery?: ConsumerLink & { title: string };
}

type DailyEntry = { title: string; href?: string };

export type NativeDailyRows =
  | { state: 'loading' }
  | { state: 'unavailable'; message: string }
  | { state: 'ready'; devotional: DailyEntry; learning?: DailyEntry };

type Navigate = (href: string) => void;
type Colors = ConsumerConfig['colors'];

interface NativeConsumerHomeProps {
  consumer: ConsumerConfig;
  presentation: NativeHomePresentation;
  artwork?: ImageSourcePropType;
  navigate: Navigate;
  daily?: NativeDailyRows;
  reloadDaily?: () => void;
}

function Action({ link, primary, colors, navigate, testID }: {
  link: ConsumerLink; primary?: boolean; colors: Colors; navigate: Navigate; testID: string;
}) {
  return (
    <Pressable accessibilityRole="link" onPress={() => navigate(link.href)} testID={testID}
      style={[styles.action, primary && { backgroundColor: colors.gold }]}>
      <Text style={[styles.actionLabel, { color: primary ? colors.hero : colors.ink }]}>{link.label}</Text>
      {primary ? <Arrow color={colors.hero} /> : null}
    </Pressable>
  );
}

function Arrow({ color }: { color: string }) {
  return <Text accessibilityElementsHidden importantForAccessibility="no" style={[styles.arrow, { color }]}>→</Text>;
}

function SearchIcon({ color }: { color: string }) {
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.searchIcon}>
    <View style={[styles.searchLens, { borderColor: color }]} />
    <View style={[styles.searchHandle, { backgroundColor: color }]} />
  </View>;
}

function BrandMark({ color }: { color: string }) {
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.brandMark, { borderColor: color }]}>
    <View style={[styles.bookSpine, { backgroundColor: color }]} />
  </View>;
}

function FeatureCard({ card, colors, theme, font, navigate }: {
  card: NativeHomePresentation['cards'][number]; colors: Colors; theme: Theme; font: string; navigate: Navigate;
}) {
  const featured = card.kind === 'read';
  const ink = featured ? colors.ink : theme.colors.text;
  return (
    <Pressable accessibilityRole="link" testID={`native-home-feature-${card.kind}`}
      onPress={() => navigate(card.href)}
      style={[styles.feature, {
        backgroundColor: featured ? colors.hero : theme.colors.surface,
        borderColor: featured ? colors.hero : theme.colors.border,
      }]}>
      <View style={styles.featureTop}>
        <Text style={[styles.eyebrow, styles.flex, { color: featured ? colors.gold : theme.colors.accent }]}>{card.label}</Text>
        <Arrow color={ink} />
      </View>
      <Text style={[styles.cardTitle, { color: ink, fontFamily: font }]}>{card.title}</Text>
      <Text style={[styles.description, { color: featured ? colors.ink : theme.colors.muted }]}>{card.summary}</Text>
    </Pressable>
  );
}

function EditorialRow({ label, title, href, navigate, theme, font, testID }: {
  label: string; title: string; href?: string; navigate: Navigate; theme: Theme; font: string; testID: string;
}) {
  const color = theme.colors.text;
  const style = [styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }];
  const content = <>
    <View style={styles.flex}>
      <Text style={[styles.eyebrow, { color: theme.colors.muted }]}>{label}</Text>
      <Text style={[styles.rowTitle, { color, fontFamily: font }]}>{title}</Text>
    </View>
    {href ? <Arrow color={color} /> : null}
  </>;

  if (!href) return <View style={style} testID={testID}>{content}</View>;
  return (
    <Pressable accessibilityRole="link" onPress={() => navigate(href)} style={style} testID={testID}>
      {content}
    </Pressable>
  );
}

function DailySections({ daily, navigate, theme, font, reload }: {
  daily: NativeDailyRows; navigate: Navigate; theme: Theme; font: string; reload?: () => void;
}) {
  if (daily.state !== 'ready') {
    return (
      <View style={[styles.row, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        accessibilityLiveRegion="polite" testID="native-home-daily-status">
        <View style={styles.flex}>
          <Text style={[styles.eyebrow, { color: theme.colors.muted }]}>Today</Text>
          <Text style={[styles.description, { color: theme.colors.text }]}>
            {daily.state === 'loading' ? 'Loading today’s readings…' : daily.message}
          </Text>
        </View>
        {daily.state === 'unavailable' && reload ? (
          <Pressable accessibilityRole="button" onPress={reload} style={styles.retry}>
            <Text style={[styles.actionLabel, { color: theme.colors.accent }]}>Try again</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.rows} testID="native-home-daily">
      <EditorialRow label="Daily Devotional" title={daily.devotional.title} href={daily.devotional.href}
        navigate={navigate} theme={theme} font={font} testID="native-home-daily-devotional" />
      <EditorialRow label="Daily Learning" title={daily.learning?.title ?? 'Unavailable for this date'} href={daily.learning?.href}
        navigate={navigate} theme={theme} font={font} testID="native-home-daily-learning" />
    </View>
  );
}

export function NativeConsumerHome({ consumer, presentation, artwork, navigate, daily, reloadDaily }: NativeConsumerHomeProps) {
  const { theme, insets } = useShell();
  const { width, fontScale } = useWindowDimensions();
  const { colors } = consumer;
  const wide = width >= 682;
  const stackCards = width < 350 || fontScale >= 1.4;
  const font = Platform.OS === 'android' ? 'serif' : theme.fonts.serif;
  const gradient = wide
    ? `linear-gradient(90deg, ${colors.hero} 32%, ${colors.hero}e6 51%, ${colors.hero}38 100%)`
    : `linear-gradient(180deg, ${colors.hero}13 0%, ${colors.hero}40 25%, ${colors.hero}bb 52%, ${colors.hero} 96%)`;
  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={{ paddingTop: insets.top }} testID="native-home">
      <View style={styles.page}>
        <View style={[styles.masthead, { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.border }]}>
          <View style={[styles.markDisc, { backgroundColor: theme.colors.background }]}>
            <BrandMark color={theme.colors.accent} />
          </View>
          <View style={styles.flex}>
            <Text style={[styles.brandTitle, { color: theme.colors.text, fontFamily: font }]}>{consumer.name}</Text>
            <Text style={[styles.brandLabel, { color: theme.colors.muted }]}>{presentation.brandLabel}</Text>
          </View>
          <Pressable accessibilityRole="link" accessibilityLabel={presentation.secondary.label}
            onPress={() => navigate(presentation.secondary.href)} style={styles.search}>
            <SearchIcon color={theme.colors.text} />
          </Pressable>
        </View>
        <View style={[styles.hero, wide && styles.heroWide, { backgroundColor: colors.hero }]} testID="native-home-hero">
          {artwork ? <>
            <Image accessibilityLabel={consumer.hero.art.alt} source={artwork} resizeMode="cover"
              style={wide ? styles.artWide : styles.artCompact} />
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { experimental_backgroundImage: gradient }]} />
          </> : null}
          <View style={[styles.intro, wide && styles.introWide]}>
            <Text accessibilityRole="header" style={[styles.heroTitle, wide && styles.heroTitleWide, { fontFamily: font, color: colors.ink }]}>
              {presentation.title}
            </Text>
            <Text style={[styles.heroCopy, { color: colors.ink }]}>{presentation.summary}</Text>
            <View style={styles.actions}>
              <Action link={presentation.primary} primary colors={colors} navigate={navigate} testID="native-home-primary" />
              <Action link={presentation.secondary} colors={colors} navigate={navigate} testID="native-home-secondary" />
            </View>
          </View>
        </View>
        {artwork ? <Text style={[styles.credit, { color: theme.colors.muted }]}>{consumer.hero.art.credit}</Text> : null}
        <View style={styles.sections}>
          <Text accessibilityRole="header" style={[styles.heading, { color: theme.colors.text, fontFamily: font }]}>{presentation.sectionTitle}</Text>
          <View style={[styles.features, stackCards && styles.featuresStacked]}>
            {presentation.cards.map(card => (
              <FeatureCard key={card.href} card={card} colors={colors} theme={theme} font={font} navigate={navigate} />
            ))}
          </View>
          {daily ? <DailySections daily={daily} theme={theme} font={font} navigate={navigate} reload={reloadDaily} /> : null}
          {presentation.discovery ? (
            <EditorialRow label={presentation.discovery.label} title={presentation.discovery.title} href={presentation.discovery.href}
              navigate={navigate} theme={theme} font={font} testID="native-home-discovery" />
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 900, alignSelf: 'center' },
  flex: { flex: 1, minWidth: 0 },
  masthead: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 17, minHeight: 59, borderBottomWidth: StyleSheet.hairlineWidth },
  markDisc: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  brandMark: { width: 16, height: 12, borderWidth: 1.5, borderRadius: 3, alignItems: 'center' },
  bookSpine: { width: 1.3, height: '100%' },
  brandTitle: { fontSize: 17, fontWeight: '700', letterSpacing: -0.4 },
  brandLabel: { fontSize: 9, fontWeight: '700', letterSpacing: 1.3, textTransform: 'uppercase' },
  search: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  searchIcon: { width: 18, height: 18 },
  searchLens: { width: 12, height: 12, borderWidth: 1.5, borderRadius: 6 },
  searchHandle: { width: 7, height: 1.5, borderRadius: 1, position: 'absolute', left: 9, top: 12, transform: [{ rotate: '45deg' }] },
  hero: { overflow: 'hidden', justifyContent: 'flex-end', minHeight: 350 },
  heroWide: { minHeight: 350, justifyContent: 'center' },
  artCompact: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' },
  artWide: { position: 'absolute', right: 0, top: 0, bottom: 0, height: '100%', width: '68%' },
  intro: { paddingHorizontal: 19, paddingBottom: 19, paddingTop: 55, gap: 10 },
  introWide: { maxWidth: 625, width: '70%', paddingHorizontal: 31, paddingVertical: 32 },
  heroTitle: { fontSize: 40, lineHeight: 43, letterSpacing: -1.6 },
  heroTitleWide: { fontSize: 54, lineHeight: 58, letterSpacing: -2.1 },
  heroCopy: { maxWidth: 288, fontSize: 14, lineHeight: 19 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 6 },
  action: { minHeight: 44, flexDirection: 'row', gap: 8, borderRadius: 8, alignItems: 'center', paddingHorizontal: 11, paddingVertical: 6 },
  actionLabel: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  arrow: { fontSize: 19, lineHeight: 21 },
  credit: { fontSize: 9, textAlign: 'right', paddingHorizontal: 16, paddingTop: 6 },
  sections: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 18, gap: 10 },
  heading: { fontSize: 25, letterSpacing: -0.6 },
  features: { flexDirection: 'row', gap: 8 },
  featuresStacked: { flexDirection: 'column' },
  feature: { flex: 1, minWidth: 0, minHeight: 123, padding: 12, gap: 5, borderRadius: 11, borderWidth: 1 },
  featureTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  eyebrow: { fontSize: 9, fontWeight: '700', letterSpacing: 0.9, textTransform: 'uppercase' },
  cardTitle: { fontSize: 20, lineHeight: 23, letterSpacing: -0.3 },
  description: { fontSize: 12, lineHeight: 17 },
  rows: { gap: 8 },
  row: { minHeight: 55, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  rowTitle: { fontSize: 18, lineHeight: 23 },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
});
