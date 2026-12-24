import { Fragment } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Btn } from '@libraryofages/auth';
import { Hero } from './aquinas/Hero';
import { useListenAction } from './listen/ListenButton';
import { useLocalDay } from './aquinas/useLocalDay';
import { observance } from './aquinas/calendar';
import { liturgicalColors } from './aquinas/Today';
import { consumerDocumentPath, courseDetails, featuredCourses, type ConsumerPanel } from './consumer';
import { CourseProgressAction, CourseProgressSummary, getCourseProgress, useCourseActivity } from './CourseProgress';
import { CardCopy, CardLabel, CardTitle, ConsumerAction, ConsumerCard, linkKeyboard, useConsumerLink } from './ConsumerUI';
import { findNode } from '@libraryofages/kit-core';
import { useNavigator } from './navigator/NavigatorProvider';
import { placeNode } from './navigator/placeMemory';
import { routeForNode } from './navigator/routes';
import { routePath } from './route';
import { useShell } from './context';
import { Page, useLoad } from './screens';

function TodayStrip() {
  const s = useShell();
  const go = useConsumerLink();
  const words = s.config.consumer!.formation!;
  const desktop = useWindowDimensions().width >= 760;
  const day = useLocalDay();
  const answer = useLoad(() => s.content.daily(day, true), [s.content, day]);
  const info = observance(day);
  const c = s.theme.colors;
  return <View testID="consumer-home-today" style={{ flexDirection: 'row', gap: desktop ? 14 : 8 }}>
    {(['learning', 'devotional'] as const).map(kind => {
      const label = words[kind === 'learning' ? 'learningLabel' : 'devotionalLabel'];
      const entry = answer.data?.date === day ? answer.data[kind] : null;
      const title = entry?.title ?? (answer.loading ? 'Loading…' : answer.error ?? 'Unavailable');
      return <Pressable key={kind} accessibilityRole="link" {...linkKeyboard} accessibilityLabel={label + ', ' + title}
        testID={'today-' + kind} onPress={() => go('/daily?part=' + kind)}
        style={[styles.strip, desktop && styles.stripWide, { backgroundColor: s.config.consumer!.colors.card,
          borderColor: c.border, borderLeftColor: info ? liturgicalColors[info.color] : c.border }]}>
        <Text style={{ color: c.accent, fontSize: 13, fontWeight: '700' }}>{label}</Text>
        <Text numberOfLines={1} style={{ color: c.text, flexShrink: 1, minWidth: 0, fontFamily: s.theme.fonts.serif, fontSize: desktop ? 18 : 15 }}>{title}</Text>
      </Pressable>;
    })}
  </View>;
}

function BiblePanel() {
  const s = useShell();
  const { bible, formation } = s.config.consumer!;
  const work = useLoad(() => s.content.work(bible!.firstWork), [s.content, bible]);
  const edition = work.data?.work.defaultEditionId;
  const desktop = useWindowDimensions().width >= 760;
  const listen = useListenAction({ target: { kind: 'edition', workId: bible!.firstWork, editionId: edition ?? '' }, follow: true });
  const said = s.webReader ? listen.error ?? listen.note : null;
  return <View testID="consumer-home-bible" style={[styles.upgrade, { backgroundColor: '#4a2a2a' }, desktop && styles.upgradeDesktop]}>
    <View style={styles.upgradeCopy}>
      <CardLabel light>{bible!.label}</CardLabel>
      <CardTitle light>{bible!.title}</CardTitle>
      <CardCopy light>{bible!.summary}</CardCopy>
    </View>
    <View style={styles.actions}>
      {edition ? <ConsumerAction tone="primary" testID="bible-listen" {...(s.webReader ? { onPress: () => { void listen.press(); } } : {})} link={{ label: formation!.listen,
        href: '/read/' + encodeURIComponent(bible!.firstWork) + '/' + encodeURIComponent(edition) + '?listen=1' }} />
        : <CardCopy light>{work.error ?? 'Loading…'}</CardCopy>}
      <ConsumerAction link={bible!.browse} tone="outline" testID="bible-browse" />
      {said ? <CardCopy light>{said}</CardCopy> : null}
    </View>
  </View>;
}

function MapPanel({ panel }: { panel: Extract<ConsumerPanel, { kind: 'map' }> }) {
  const s = useShell();
  const go = useConsumerLink();
  const catalogue = useLoad(() => s.content.catalogue(), [s.content]);
  const works = new Map(catalogue.data?.works.map(work => [work.id, work.title]));
  const groups = catalogue.data?.sections?.flatMap(section => section.groups) ?? [];
  return (
    <ConsumerCard testID="consumer-home-map" style={styles.panel}>
      <CardLabel>{panel.label}</CardLabel>
      {groups.length ? <>
        <CardTitle>{groups.length} books, {works.size} printed volumes</CardTitle>
        {panel.collections.map(id => groups.find(group => group.id === id)).map(group => group ? (
          <Pressable key={group.id} accessibilityRole="link" {...linkKeyboard} style={styles.group} onPress={() => go(`/collections/${group.id}`)}>
            <Text style={[styles.groupTitle, { color: s.theme.colors.text }]}>{group.title}</Text>
            <Text style={[styles.groupParts, { color: s.theme.colors.muted, borderLeftColor: s.theme.colors.accent }]}>
              {group.workIds.length > 2 ? `${group.workIds.length} printed volumes` : group.workIds.map(id => works.get(id)).join(' · ')}
            </Text>
          </Pressable>
        ) : null)}
      </> : <CardCopy>{catalogue.error ?? 'Loading the canon…'}</CardCopy>}
      <ConsumerAction link={panel.action} testID="consumer-home-map-open" />
    </ConsumerCard>
  );
}

function FeaturedCoursePanel({ panel }: { panel: Extract<ConsumerPanel, { kind: 'course' }> }) {
  const s = useShell();
  const result = useLoad(() => s.content.course(panel.id), [s.content, panel.id]);
  const course = result.data?.course;
  const first = course?.lessons[0];
  const activity = useCourseActivity();
  const progress = course ? getCourseProgress(course, activity) : null;
  const overview = `/courses/${encodeURIComponent(panel.id)}`;
  return (
    <ConsumerCard testID="consumer-home-featured-course" style={styles.panel}>
      <CardLabel>{panel.label}</CardLabel>
      {course ? <>
        <CardTitle>{course.title}</CardTitle>
        {course.summary ? <CardCopy>{course.summary}</CardCopy> : null}
        {course.lessons.length ? <CardLabel>{courseDetails({ ...course, lessonCount: course.lessons.length })}</CardLabel> : null}
        {progress ? <CourseProgressSummary progress={progress} /> : null}
        {progress?.started ? <CourseProgressAction course={course} progress={progress} /> : <ConsumerAction
          link={{ label: panel.action, href: first?.access.state === 'free' ? consumerDocumentPath(first.document) : overview }}
          testID="consumer-home-course-start" />}
        <ConsumerAction link={{ label: 'See all lessons', href: overview }} />
      </> : <CardCopy>{result.error ?? 'Loading the course…'}</CardCopy>}
      {result.error ? <Btn label="Try again" variant="ghost" onPress={result.reload} /> : null}
    </ConsumerCard>
  );
}

function CoursesPanel({ panel }: { panel: Extract<ConsumerPanel, { kind: 'courses' }> }) {
  const s = useShell();
  const result = useLoad(() => s.content.courses(), [s.content]);
  const first = featuredCourses(result.data ?? [], s.consumer!.firstCourse)[0];
  const activity = useCourseActivity();
  const progress = first ? getCourseProgress(first, activity) : null;
  return (
    <ConsumerCard testID="consumer-home-courses" style={styles.panel}>
      <CardLabel>{panel.label}</CardLabel>
      <CardTitle>{panel.title}</CardTitle>
      {first ? <>
        <ConsumerAction link={{ label: first.title, href: `/courses/${encodeURIComponent(first.id)}` }} testID="consumer-home-first-course" />
        {courseDetails(first) ? <CardCopy>{courseDetails(first)}</CardCopy> : null}
        {progress ? <CourseProgressSummary progress={progress} /> : null}
        {progress?.started ? <CourseProgressAction course={first} progress={progress} /> : null}
      </> : <CardCopy>{result.error ?? 'Loading courses…'}</CardCopy>}
      <ConsumerAction link={panel.action} />
    </ConsumerCard>
  );
}

/** On a website with this shell's reader: go on with the last book, and today's reading (the phone Home's first two rows). */
function ReadingPanels() {
  const s = useShell();
  const nav = useNavigator();
  const compact = useWindowDimensions().width < 760;
  const day = useLocalDay();
  const daily = useLoad(() => s.config.features.daily ? s.content.daily(day) : Promise.resolve(null), [s.content, day, s.config.features.daily]);
  const tree = nav?.tree ?? null;
  const place = nav?.place ? placeNode(tree, nav.place) : null;
  // The book opens at its saved page; without one (it was only opened from a link) at the chapter last shown.
  const target = place && routeForNode(place);
  const work = target?.name === 'read' ? (target.unit ? `${target.workId}:${target.unit}` : target.workId) : null;
  const { progressSync, positionStore } = s;
  const saved = useLoad(() => work ? (progressSync?.positionStore() ?? positionStore).load(work).catch(() => null) : Promise.resolve(null),
    [work, progressSync, positionStore]);
  const placeRoute = saved.loading ? null : target;
  const kept = placeRoute?.name === 'read' && saved.data?.chapterIndex === place?.target?.chapterIndex;
  const today = daily.data?.date === day ? daily.data : null;
  const todayNode = tree && today?.document?.kind === 'tree' ? findNode(tree, today.document.id) : null;
  const todayRoute = todayNode ? routeForNode(todayNode) : null;
  if (!placeRoute && !todayRoute) return null;
  const column = compact ? undefined : styles.panelColumn;
  return <View style={[styles.panels, !compact && styles.panelsDesktop]}>
    {place && placeRoute ? <View style={column}><ConsumerCard testID="consumer-home-continue" style={styles.panel}>
      <CardLabel>Reading</CardLabel>
      <CardTitle>{place.displayTitle}</CardTitle>
      <ConsumerAction link={{ label: 'Continue', href: routePath(kept && placeRoute.name === 'read' ? { ...placeRoute, at: null } : placeRoute) }} testID="consumer-home-continue-open" />
    </ConsumerCard></View> : null}
    {today && todayRoute ? <View style={column}><ConsumerCard testID="consumer-home-reading" style={styles.panel}>
      <CardLabel>{today.eyebrow ?? 'Today’s reading'}</CardLabel>
      <CardTitle>{today.title}</CardTitle>
      {today.dateLabel ? <CardCopy>{today.dateLabel}</CardCopy> : null}
      <ConsumerAction link={{ label: 'Read or listen', href: routePath(todayRoute) }} testID="consumer-home-reading-open" />
    </ConsumerCard></View> : null}
  </View>;
}

export function ConsumerHome() {
  const s = useShell();
  const consumer = s.consumer!;
  const { colors, hero, shelf, upgrade } = consumer;
  const go = useConsumerLink();
  const compact = useWindowDimensions().width < 760;
  const shelfSection = (
      <View style={styles.shelf}>
        <CardTitle>{shelf.title}</CardTitle>
        <View style={[styles.shelfEntries, !compact && styles.shelfEntriesDesktop]}>
          {shelf.entries.map(entry => (
            <Pressable accessibilityRole="link" {...linkKeyboard} accessibilityLabel={entry.title} key={entry.href}
              style={compact ? undefined : styles.shelfEntry} onPress={() => go(entry.href)}>
              <ConsumerCard style={styles.shelfTile}>
                <CardLabel>{entry.label}</CardLabel>
                <Text style={[styles.shelfTitle, { color: s.theme.colors.text, fontFamily: s.theme.fonts.serif }]}>{entry.title}</Text>
              </ConsumerCard>
            </Pressable>
          ))}
        </View>
      </View>
  );
  const upgradeSection = !s.consumerShowUpgrade ? null : (
      <View style={[styles.upgrade, { backgroundColor: colors.hero }, !compact && styles.upgradeDesktop]}>
        <View style={styles.upgradeCopy}>
          <CardLabel light>Lifetime access</CardLabel>
          <CardTitle light>{upgrade.title}</CardTitle>
          <CardCopy light>{upgrade.summary}</CardCopy>
        </View>
        <ConsumerAction link={upgrade.action} tone="primary" testID="consumer-home-upgrade" />
      </View>
  );
  const panels = (
      <View style={[styles.panels, !compact && styles.panelsDesktop]}>
        {consumer.panels.map((panel, i) => (
          <View key={i} style={compact ? undefined : styles.panelColumn}>
            {panel.kind === 'daily' ? (consumer.formation ? <TodayStrip /> : <ConsumerAction link={{ label: panel.label, href: '/daily' }} />)
              : panel.kind === 'map' ? <MapPanel panel={panel} />
              : panel.kind === 'course' ? <FeaturedCoursePanel panel={panel} />
              : <CoursesPanel panel={panel} />}
          </View>
        ))}
      </View>
  );
  if (consumer.homeOrder) {
    const sections = {
      strip: <TodayStrip />, hero: <Hero featured />, courses: panels, bible: <BiblePanel />,
      upgrade: upgradeSection, shelf: shelfSection,
    };
    return <Page wide testID="consumer-home">
      {consumer.homeOrder.filter(key => sections[key]).map(key => <Fragment key={key}>
        <View testID={'home-section-' + key}>{sections[key]}</View>
        {key === 'hero' && s.webReader ? <ReadingPanels /> : null}
      </Fragment>)}
    </Page>;
  }
  return (
    <Page wide testID="consumer-home">
      <View testID="consumer-hero" style={[styles.hero, { backgroundColor: colors.hero }, !compact && styles.heroDesktop]}>
        <View style={[styles.introduction, compact ? styles.introPhone : styles.introDesktop]}>
          <CardLabel light>{hero.label}</CardLabel>
          <Text accessibilityRole="header" style={[styles.heroTitle, compact && styles.heroTitlePhone,
            { color: colors.ink, fontFamily: s.theme.fonts.serif }]}>{hero.title}</Text>
          <CardCopy light>{hero.summary}</CardCopy>
          <View style={styles.actions}>
            <ConsumerAction link={hero.primary} tone="primary" testID="consumer-hero-primary" />
            <ConsumerAction link={hero.secondary} tone="outline" testID="consumer-hero-listen" />
          </View>
        </View>
        {s.consumerArtwork ? <View style={[styles.art, compact ? { height: 188 } : styles.artDesktop]}>
          <img src={s.consumerArtwork} alt={hero.art.alt} style={{
            position: 'absolute', width: '100%', height: '100%', inset: 0,
            objectFit: 'cover', objectPosition: compact ? 'center 32%' : 'center 28%',
          }} />
          <span aria-hidden="true" style={{
            position: 'absolute', inset: 0, pointerEvents: 'none',
            background: compact ? 'linear-gradient(0deg, #0008, transparent 38%)'
              : `linear-gradient(90deg, ${colors.hero} 0%, transparent 22%), linear-gradient(0deg, #06050099 0%, transparent 24%)`,
          }} />
          <Text style={styles.credit}>{hero.art.credit}</Text>
        </View> : null}
      </View>
      {s.webReader ? <ReadingPanels /> : null}
      {panels}
      {shelfSection}
      {upgradeSection}
    </Page>
  );
}

const styles = StyleSheet.create({
  strip: { flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8,
    borderWidth: 1, borderLeftWidth: 5, justifyContent: 'center', gap: 2 },
  stripWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 14, paddingHorizontal: 16 },
  hero: { borderRadius: 14, overflow: 'hidden' },
  heroDesktop: { flexDirection: 'row', minHeight: 350 },
  introduction: { gap: 14, justifyContent: 'center' },
  introPhone: { paddingHorizontal: 22, paddingVertical: 20 },
  introDesktop: { flex: 1.05, padding: 36 },
  heroTitle: { fontSize: 54, lineHeight: 56, fontWeight: '400', letterSpacing: -1.8 },
  heroTitlePhone: { fontSize: 41, lineHeight: 43, letterSpacing: -1.4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 5 },
  art: { minWidth: 0, position: 'relative', justifyContent: 'flex-end', alignItems: 'flex-end' },
  artDesktop: { flex: 1, minHeight: 350 },
  credit: { color: '#fff6e2', backgroundColor: '#20170dbf', fontSize: 10, paddingHorizontal: 7, paddingVertical: 3, margin: 9 },
  panels: { gap: 14 },
  panelsDesktop: { flexDirection: 'row', alignItems: 'stretch' },
  panel: { flexGrow: 1 },
  panelColumn: { flex: 1, minWidth: 0 },
  group: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 10 },
  groupTitle: { flex: 1, fontWeight: '600', fontSize: 14 },
  groupParts: { flex: 1.2, borderLeftWidth: 2, paddingLeft: 10, paddingVertical: 6, fontSize: 14, lineHeight: 19 },
  shelf: { gap: 12, paddingTop: 10 },
  shelfEntries: { gap: 12 },
  shelfEntriesDesktop: { flexDirection: 'row', flexWrap: 'wrap' },
  shelfEntry: { minWidth: 162, flexGrow: 1, flexBasis: 0 },
  shelfTile: { minHeight: 90, flexGrow: 1, justifyContent: 'center' },
  shelfTitle: { fontSize: 21, lineHeight: 25 },
  upgrade: { marginTop: 8, padding: 21, borderRadius: 12, gap: 15, alignItems: 'flex-start' },
  upgradeDesktop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  upgradeCopy: { flexShrink: 1, gap: 6 },
});
