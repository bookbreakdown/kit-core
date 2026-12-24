import { firstOpening } from '../navigator/firstOpening';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  dailyDateKey, findNode, timeLeft, type Access, type ContentTreeAnswer, type DocumentRef, type TreeNode,
} from '@libraryofages/kit-core';
import { usePlaybackClock } from '@libraryofages/player';
import { courseDetails, type ConsumerConfig, type NavigatorConfig, type NavigatorHomeSection } from '../consumer';
import type { CourseEntry, DailyAnswer } from '../content';
import { useShell } from '../context';
import { NavigationMenuButton, useNavigationMenu } from '../NativeNavigationEntry';
import { NativeDailyArchive } from '../NativeDailyArchive';
import { useNavigator, type NavigatorState } from '../navigator/NavigatorProvider';
import { useContinuousPlayback } from '../navigator/ContinuousPlayback';
import { placeNode } from '../navigator/placeMemory';
import { routeForNode } from '../navigator/routes';
import { useNavigatorSwitches } from '../navigator/switches';
import { documentRoute, type Route } from '../route';
import { useLoad } from '../screens';
import { type HomeListenComponent } from './HomeListen';
import { ListenButton, listenFromAccess } from '../listen/ListenButton';
import { CourseProgressAction, CourseProgressSummary, getCourseProgress, useCourseActivity } from '../CourseProgress';

/**
 * Chunk 10 (spec continuous-bible-navigation, behaviours 9 and 12, M12 and M16): the Home of an app whose navigator is
 * active (its config has the `consumer.navigator` block and the API answered `/toc`). It renders the configured
 * `homeSections` in order, each from what the API returned (the tree, `/daily`, `/courses`); it decides no eligibility of
 * its own. Before the tree loads, the shell keeps today's Home (`NativeConsumerHome`) exactly.
 */
export interface NavigatorHomeProps {
  consumer: ConsumerConfig;
  /** The Listen control on each content row: the shared `ListenButton` (Chunk 9c) unless a host passes another. */
  Listen?: HomeListenComponent;
}

type Colors = ConsumerConfig['colors'];

const WORDS_PER_MINUTE = 200;
const DAILY_SECTIONS: NavigatorHomeSection[] = ['today', 'dailyDevotional', 'dailyLearning'];

function useToday(): string {
  const [date, setDate] = useState(() => dailyDateKey(new Date()));
  useEffect(() => {
    const update = () => setDate(dailyDateKey(new Date()));
    const app = AppState.addEventListener('change', (state) => { if (state === 'active') update(); });
    const clock = setInterval(update, 60_000);
    return () => { app.remove(); clearInterval(clock); };
  }, []);
  return date;
}

/** "2:31 left" style: hours and minutes, or minutes alone. */
export function formatLeft(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min left`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min left` : `${h} h left`;
}

/** The leaf a document reference names: a tree item (`kind: 'tree'`, the Ethiopian Bible's reading plan). */
function treeNodeFor(tree: ContentTreeAnswer, ref: DocumentRef | null | undefined): TreeNode | null {
  return ref?.kind === 'tree' ? findNode(tree, ref.id) : null;
}

/** Books (or parts) the tree flags as found only in this canon, in canon order. */
function onlyInBooks(tree: ContentTreeAnswer): TreeNode[] {
  const out: TreeNode[] = [];
  const walk = (n: TreeNode) => {
    if (n.kind === 'book' && n.flags?.onlyInEthiopia) { out.push(n); return; }
    n.children?.forEach(walk);
  };
  walk(tree.root);
  return out;
}

export function NavigatorHome({ consumer, Listen = ListenButton }: NavigatorHomeProps) {
  const s = useShell();
  const nav = useNavigator();
  if (!nav?.tree) return null;
  return <NavigatorHomeBody consumer={consumer} nav={nav as NavigatorState & { tree: ContentTreeAnswer }} Listen={Listen} s={s} />;
}

function NavigatorHomeBody({ consumer, nav, Listen, s }: {
  consumer: ConsumerConfig; nav: NavigatorState & { tree: ContentTreeAnswer }; Listen: HomeListenComponent; s: ReturnType<typeof useShell>;
}) {
  const { theme, insets } = s;
  const menu = useNavigationMenu();
  const switches = useNavigatorSwitches();
  const clock = usePlaybackClock();
  const config: NavigatorConfig = nav.config;
  const sections = config.homeSections;
  const copy = config.home ?? {};
  const tree = nav.tree;
  const colors = consumer.colors;
  const font = Platform.OS === 'android' ? 'serif' : theme.fonts.serif;
  const date = useToday();
  const wantsDaily = sections.some((x) => DAILY_SECTIONS.includes(x));
  const daily = useLoad<DailyAnswer | null>(() => (wantsDaily ? s.content.daily(date) : Promise.resolve(null)), [s.content, date, wantsDaily]);
  const today = daily.data && daily.data.date === date ? daily.data : null;
  const wantsCourses = sections.includes('courses');
  const courses = useLoad<CourseEntry[] | null>(() => (wantsCourses ? s.content.courses() : Promise.resolve(null)), [s.content, wantsCourses]);
  const activity = useCourseActivity();
  const go = (route: Route | null) => { if (route) s.navigate(route); };
  const audioId = useContinuousPlayback()?.nodeId;
  const openNode = (node: TreeNode, at?: string) => {
    if (audioId && nav.sync === 'following') nav.setSync('detached');
    nav.noteOpened(node);
    const route = routeForNode(node);
    go(at && route?.name === 'read' ? { ...route, at } : route);
  };
  // Back to the verse, when the kept place has one.
  const continueReading = (node: TreeNode) => openNode(node, nav.place?.id === node.id ? nav.place.at : undefined);
  const openMenuAt = (id: string) => menu?.open({ at: id });

  // The saved place: the reader position this session, else the one kept on the device.
  const current = nav.currentId ? findNode(tree, nav.currentId) : null;
  const place = nav.place ? placeNode(tree, nav.place) : current && routeForNode(current) ? current : null;
  const extendedOn = !!switches?.state.extended;
  const hasExtended = !!switches?.switches.some((x) => x.id === 'extended');

  const placeMeta = (node: TreeNode): string | null => {
    if (!findNode(tree, node.id) || !switches) return null;
    const seconds = clock && audioId === node.id ? clock.positionSeconds : null;
    try {
      return formatLeft(timeLeft(tree, { nodeId: node.id, seconds }, switches.treeSwitches, switches.state, { wordsPerMinute: WORDS_PER_MINUTE }).seconds);
    } catch {
      return null;
    }
  };

  const startReading = () => {
    const step = firstOpening(tree, tree.root.id, switches?.treeSwitches ?? [], switches?.state ?? {});
    if (step && 'node' in step) openNode(step.node);
    else if (step) openMenuAt(step.pending.id);
  };

  const heroFirst = sections[0] === 'dailyDevotional';
  const books = tree.root.counts?.books;
  const render: Record<NavigatorHomeSection, () => ReactNode> = {
    continue: () => place ? <Section key="continue" id="continue" title="Continue" theme={theme} font={font}>
      <Card theme={theme} font={font} testID="home-continue" onPress={() => continueReading(place)}
        eyebrow={clock?.playing && current?.id === place.id ? 'Listening' : 'Reading'} title={place.displayTitle}
        meta={placeMeta(place)} listen={<Listen target={{ kind: 'node', node: place }} accessibilityLabel={`Listen to ${place.displayTitle}`} testID="home-continue-listen" />} />
    </Section> : null,

    today: () => {
      if (!today) return null;
      const node = treeNodeFor(tree, today.document);
      const docRoute = node ? routeForNode(node) : documentRoute(today.document);
      return <Section key="today" id="today" title="Today’s reading" aside={shortDate(today.dateLabel)} theme={theme} font={font}>
        <Card theme={theme} font={font} testID="home-today" onPress={() => (node ? openNode(node) : go(docRoute))}
          eyebrow={today.eyebrow ?? 'Today’s reading'} title={today.title} meta="Read or listen"
          listen={<Listen target={node ? { kind: 'node', node } : { kind: 'document', document: today.document }}
            accessibilityLabel={`Listen to today’s reading, ${today.title}`} testID="home-today-listen" />} />
      </Section>;
    },

    onlyIn: () => {
      const list = onlyInBooks(tree);
      if (!list.length) return null;
      return <Section key="onlyIn" id="onlyIn" title={copy.onlyInTitle ?? `Only in ${consumer.name}`} theme={theme} font={font}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
          {list.map((book) => <Tile key={book.id} theme={theme} font={font} testID={`home-onlyin-${book.id}`}
            title={book.displayTitle} meta={book.counts?.volumes && book.counts.volumes > 1 ? `${book.counts.volumes} books` : null}
            onPress={() => openMenuAt(book.id)} narrow />)}
        </ScrollView>
      </Section>;
    },

    featuredExtended: () => {
      const ext = copy.extended;
      if (!ext || !hasExtended) return null;
      const resume = !!nav.extendedPlace;
      return <View key="featuredExtended" testID="home-section-featuredExtended"
        style={[styles.featured, { backgroundColor: colors.hero }]}>
        <Text accessibilityRole="header" style={[styles.featuredTitle, { color: colors.ink, fontFamily: font }]}>{ext.title}</Text>
        <Text style={[styles.copy, { color: colors.ink }]}>{ext.summary}</Text>
        {tree.root.counts?.extended ? <Text style={[styles.meta, { color: colors.ink }]}>{`${tree.root.counts.extended} texts, played straight through.`}</Text> : null}
        <Listen target={{ kind: 'extended' }} tone="hero" label={resume ? ext.resume : ext.action}
          accessibilityLabel={`${resume ? ext.resume : ext.action}: ${ext.title}`} testID="home-extended-listen" />
      </View>;
    },

    listen: () => {
      const first = firstOpening(tree, tree.root.id, switches?.treeSwitches ?? [], switches?.state ?? {}, { audioOnly: true });
      const firstNode = first && 'node' in first ? first.node : null;
      const playing = audioId ? findNode(tree, audioId) : null;
      if (!firstNode && !playing) return null;
      return <Section key="listen" id="listen" title="Listen" theme={theme} font={font}>
        {playing ? <Card theme={theme} font={font} testID="home-listen-continue" onPress={() => openNode(playing)}
          eyebrow="Continue listening" title={playing.displayTitle} meta={placeMeta(playing)}
          listen={<Listen target={{ kind: 'node', node: playing }} accessibilityLabel={`Listen to ${playing.displayTitle}`} testID="home-listen-continue-listen" />} /> : null}
        {firstNode ? <Card theme={theme} font={font} testID="home-listen-start" onPress={() => openNode(firstNode)}
          eyebrow={extendedOn ? 'Extended canon' : `The whole ${tree.root.title}`} title={`From ${firstNode.displayTitle}`}
          meta={switches?.state.summaries ? 'Summaries skipped' : null}
          listen={<Listen target={{ kind: 'node', node: firstNode }} accessibilityLabel={`Listen from ${firstNode.displayTitle}`} testID="home-listen-start-listen" />} /> : null}
      </Section>;
    },

    courses: () => {
      const list = courses.data ?? [];
      if (!list.length) return null;
      return <Section key="courses" id="courses" title="Courses" theme={theme} font={font}
        action={s.tabs.includes('courses') ? { label: 'All', onPress: () => s.navigate({ name: 'tab', tab: 'courses' }) } : undefined}>
        {list.map((course) => {
          const progress = getCourseProgress(course, activity);
          return <View key={course.id}>
            <Card theme={theme} font={font} testID={`home-course-${course.id}`}
              onPress={() => s.navigate({ name: 'course', courseId: course.id })}
              eyebrow={course.access?.state === 'free' ? 'Free' : 'Course'} title={course.title}
              meta={courseDetails(course) || null} details={<CourseProgressSummary progress={progress} />}
              listen={<Listen target={{ kind: 'course', courseId: course.id }} accessibilityLabel={`Listen to ${course.title}`} testID={`home-course-${course.id}-listen`} />} />
            {progress.started ? <CourseProgressAction course={course} progress={progress} /> : null}
          </View>;
        })}
      </Section>;
    },

    browse: () => {
      const bands = (tree.root.children ?? []).filter((n) => n.kind === 'group' && n.counts?.books);
      if (!bands.length) return null;
      const ext = copy.extended;
      return <Section key="browse" id="browse" title="Browse" theme={theme} font={font}>
        <View style={styles.grid}>
          {bands.map((band) => <Tile key={band.id} theme={theme} font={font} testID={`home-browse-${band.id}`} title={band.displayTitle}
            meta={browseMeta(band)} onPress={() => openMenuAt(band.id)} />)}
          {ext && hasExtended && tree.root.counts?.extended ? <Tile theme={theme} font={font} testID="home-browse-extended" title={ext.title}
            meta={`${tree.root.counts.extended} texts`}
            onPress={() => { void switches?.setSwitch('extended', true); openMenuAt(tree.root.id); }} /> : null}
        </View>
      </Section>;
    },

    dailyDevotional: () => heroFirst ? null : <View key="dailyDevotional">{devotionalBlock(false)}</View>,

    dailyLearning: () => {
      const learning = today?.learning;
      if (!learning) return null;
      return <Section key="dailyLearning" id="dailyLearning" title="Today’s learning" aside={shortDate(today?.dateLabel)} theme={theme} font={font}>
        <Card theme={theme} font={font} testID="home-learning" onPress={() => go(documentRoute(learning.document))}
          eyebrow="Daily Learning" title={learning.title} meta="Read or listen"
          listen={<Listen target={{ kind: 'document', document: learning.document }} info={listenFromAccess(learning.access)} accessibilityLabel={`Listen to ${learning.title}`} testID="home-learning-listen" />} />
      </Section>;
    },

    summaParts: () => {
      const parts = (tree.root.children ?? []).filter((n) => n.kind === 'part');
      if (!parts.length) return null;
      const articles = tree.root.counts?.articles;
      return <Section key="summaParts" id="summaParts" title={tree.root.title} aside={articles ? `${articles.toLocaleString('en-US')} articles` : null} theme={theme} font={font}>
        <View style={styles.grid}>
          {parts.map((part) => <Tile key={part.id} theme={theme} font={font} testID={`home-part-${part.id}`} title={part.displayTitle}
            meta={part.counts?.questions ? `${part.counts.questions} q.` : null} onPress={() => openMenuAt(part.id)} />)}
        </View>
      </Section>;
    },

    archives: () => <Archives key="archives" theme={theme} font={font} onNavigate={(route) => s.navigate(route)} />,
  };

  function devotionalBlock(hero: boolean): ReactNode {
    const devotional = today ? devotionalOf(today) : null;
    if (!devotional || !today) {
      if (!hero) return null;
      return <View style={styles.heroBody} testID="home-devotional-status" accessibilityLiveRegion="polite">
        <Text style={[styles.copy, { color: colors.ink }]}>{daily.loading ? 'Loading today’s devotional…' : 'Today’s devotional is unavailable.'}</Text>
        {!daily.loading ? <Pressable accessibilityRole="button" onPress={daily.reload} style={styles.retry}>
          <Text style={[styles.actionLabel, { color: colors.gold }]}>Try again</Text>
        </Pressable> : null}
      </View>;
    }
    const eyebrow = [today.eyebrow ?? 'Today’s devotional', today.occasion?.label].filter(Boolean).join(' · ');
    const minutes = today.audio?.durationSeconds ? `${Math.max(1, Math.round(today.audio.durationSeconds / 60))} min` : null;
    const meta = [today.dateLabel, today.source?.reference ? `from ${today.source.reference}` : null, minutes].filter(Boolean).join(' · ');
    const ink = hero ? colors.ink : theme.colors.text;
    const body = <View style={hero ? styles.heroBody : [styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]} testID="home-devotional">
      <Text style={[styles.eyebrow, { color: hero ? colors.gold : theme.colors.accent }]}>{eyebrow}</Text>
      <Text accessibilityRole="header" style={[hero ? styles.heroTitle : styles.cardTitle, { color: ink, fontFamily: font }]}>{devotional.title}</Text>
      {meta ? <Text style={[styles.meta, { color: hero ? colors.ink : theme.colors.muted }]}>{meta}</Text> : null}
      <View style={styles.actions}>
        <Listen target={{ kind: 'document', document: devotional.document }} tone={hero ? 'hero' : 'card'} info={listenFromAccess(devotional.access)}
          accessibilityLabel={`Listen to today’s devotional, ${devotional.title}`} testID="home-devotional-listen" />
        <Pressable accessibilityRole="link" testID="home-devotional-read" onPress={() => go(documentRoute(devotional.document))}
          style={[styles.outline, { borderColor: hero ? colors.gold : theme.colors.border }]}>
          <Text style={[styles.actionLabel, { color: ink }]}>Read</Text>
        </Pressable>
      </View>
    </View>;
    return hero ? body : <Section id="dailyDevotional" title="Today’s devotional" theme={theme} font={font}>{body}</Section>;
  }

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={{ paddingBottom: 18 }} testID="navigator-home">
      <View style={[styles.hero, { backgroundColor: colors.hero, paddingTop: insets.top + 6 }]} testID="home-hero">
        <View style={styles.masthead}>
          <NavigationMenuButton color={colors.ink} />
          <Text style={[styles.brand, { color: colors.gold }]}>{consumer.nativeHome?.brandLabel ?? consumer.name}</Text>
        </View>
        {heroFirst ? devotionalBlock(true) : <View style={styles.heroBody}>
          <Text accessibilityRole="header" style={[styles.heroTitle, { color: colors.ink, fontFamily: font }]}>
            {copy.title ?? consumer.nativeHome?.title ?? consumer.name}
          </Text>
          {copy.summary ?? consumer.nativeHome?.summary ? <Text style={[styles.copy, { color: colors.ink }]}>{copy.summary ?? consumer.nativeHome?.summary}</Text> : null}
          <Pressable accessibilityRole="button" testID="home-hero-primary" onPress={() => (place ? continueReading(place) : startReading())}
            style={[styles.heroButton, { backgroundColor: colors.gold }]}>
            <Text style={[styles.heroButtonLabel, { color: colors.hero }]}>{place ? `Continue ${place.displayTitle}` : 'Start reading'}</Text>
            <Text accessibilityElementsHidden importantForAccessibility="no" style={[styles.heroButtonLabel, { color: colors.hero }]}>→</Text>
          </Pressable>
          <Pressable accessibilityRole="button" testID="home-hero-explore" onPress={() => openMenuAt(tree.root.id)}
            style={[styles.heroButton, styles.outline, { borderColor: colors.gold }]}>
            <Text style={[styles.heroButtonLabel, { color: colors.ink }]}>{books ? `Explore the ${books} books` : `Explore ${config.title ?? tree.root.title}`}</Text>
          </Pressable>
        </View>}
      </View>
      <View style={styles.sections}>
        {sections.map((section) => render[section]())}
      </View>
    </ScrollView>
  );
}

function devotionalOf(answer: DailyAnswer): { title: string; document: DocumentRef; access?: Access } | null {
  if (answer.devotional) return { title: answer.devotional.title, document: answer.devotional.document, access: answer.devotional.access };
  return answer.document.kind === 'devotional' ? { title: answer.title, document: answer.document, ...(answer.audio?.access ? { access: answer.audio.access } : {}) } : null;
}

/** "Sunday 13 December 2026" → "13 Dec"; anything else as given. */
function shortDate(label: string | null | undefined): string | null {
  if (!label) return null;
  const m = /(\d{1,2}) ([A-Z][a-z]{2})[a-z]*/.exec(label);
  return m ? `${m[2]} ${m[1]}` : label;
}

function browseMeta(band: TreeNode): string {
  const b = band.counts?.books ?? 0;
  const v = band.counts?.volumes;
  return `${b} ${b === 1 ? 'book' : 'books'}${v && v !== b ? ` · ${v} volumes` : ''}`;
}

function Archives({ theme: t, font: f, onNavigate }: { theme: ThemeLike; font: string; onNavigate(route: Route): void }) {
  const [open, setOpen] = useState<'devotional' | 'learning' | null>(null);
  return <Section id="archives" title="Past days" theme={t} font={f}>
    <View style={styles.grid}>
      {(['devotional', 'learning'] as const).map((kind) => <Tile key={kind} theme={t} font={f} testID={`home-archive-${kind}`}
        title={kind === 'devotional' ? 'Devotionals' : 'Daily Learning'} meta={open === kind ? 'Hide the list' : 'Earlier days'}
        onPress={() => setOpen((o) => (o === kind ? null : kind))} />)}
    </View>
    {open ? <NativeDailyArchive kind={open} onNavigate={onNavigate} /> : null}
  </Section>;
}

type ThemeLike = ReturnType<typeof useShell>['theme'];

function Section({ id, title, aside, action, theme, font, children }: {
  id: string; title: string; aside?: string | null; action?: { label: string; onPress(): void };
  theme: ThemeLike; font: string; children: ReactNode;
}) {
  return <View style={styles.section} testID={`home-section-${id}`}>
    <View style={styles.sectionHead}>
      <Text accessibilityRole="header" style={[styles.heading, { color: theme.colors.text, fontFamily: font }]}>{title}</Text>
      {action ? <Pressable accessibilityRole="link" onPress={action.onPress} style={styles.headLink}>
        <Text style={[styles.aside, { color: theme.colors.accent }]}>{action.label}</Text>
      </Pressable> : aside ? <Text style={[styles.aside, { color: theme.colors.accent }]}>{aside}</Text> : null}
    </View>
    {children}
  </View>;
}

function Card({ eyebrow, title, meta, onPress, listen, details, theme, font, testID }: {
  eyebrow?: string | null; title: string; meta?: string | null; onPress(): void; listen?: ReactNode;
  details?: ReactNode;
  theme: ThemeLike; font: string; testID: string;
}) {
  return <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]} testID={testID}>
    <Pressable accessibilityRole="link" onPress={onPress} testID={`${testID}-open`} style={styles.cardText}>
      {eyebrow ? <Text style={[styles.eyebrow, { color: theme.colors.accent }]}>{eyebrow}</Text> : null}
      <Text style={[styles.cardTitle, { color: theme.colors.text, fontFamily: font }]}>{title}</Text>
      {meta ? <Text style={[styles.meta, { color: theme.colors.muted }]}>{meta}</Text> : null}
      {details}
    </Pressable>
    {listen}
  </View>;
}

function Tile({ title, meta, onPress, theme, font, testID, narrow }: {
  title: string; meta?: string | null; onPress(): void; theme: ThemeLike; font: string; testID: string; narrow?: boolean;
}) {
  return <Pressable accessibilityRole="button" onPress={onPress} testID={testID}
    style={[styles.tile, narrow && styles.tileNarrow, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
    <Text style={[styles.tileTitle, { color: theme.colors.text, fontFamily: font }]}>{title}</Text>
    {meta ? <Text style={[styles.meta, { color: theme.colors.muted }]}>{meta}</Text> : null}
  </Pressable>;
}

const styles = StyleSheet.create({
  hero: { paddingHorizontal: 18, paddingBottom: 22, gap: 12 },
  masthead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  brand: { fontSize: 13, fontWeight: '700', letterSpacing: 1.6, textTransform: 'uppercase' },
  heroBody: { gap: 12 },
  heroTitle: { fontSize: 32, lineHeight: 38, letterSpacing: -0.8 },
  copy: { fontSize: 15, lineHeight: 21 },
  heroButton: { minHeight: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18 },
  heroButtonLabel: { fontSize: 17, fontWeight: '700' },
  outline: { borderWidth: 1.5, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  actionLabel: { fontSize: 14, fontWeight: '700' },
  retry: { minHeight: 44, justifyContent: 'center' },
  sections: { paddingHorizontal: 16, paddingTop: 14, gap: 18 },
  section: { gap: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  heading: { fontSize: 22, letterSpacing: -0.4, flexShrink: 1 },
  headLink: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' },
  aside: { fontSize: 13, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  cardText: { gap: 3, minHeight: 44 },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  cardTitle: { fontSize: 19, lineHeight: 24 },
  meta: { fontSize: 13, lineHeight: 18 },
  strip: { gap: 8, paddingRight: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { flexGrow: 1, flexBasis: '45%', minHeight: 72, borderWidth: 1, borderRadius: 12, padding: 12, gap: 3 },
  tileNarrow: { flexGrow: 0, flexBasis: 'auto', width: 170 },
  tileTitle: { fontSize: 17, lineHeight: 22 },
  featured: { borderRadius: 16, padding: 16, gap: 8 },
  featuredTitle: { fontSize: 22, lineHeight: 27 },
});
