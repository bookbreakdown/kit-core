import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { isOffline, Btn, Card, Field, MagicLinkLanding, ManageAccount, PasswordSetupScreen, Row, SignInFlow, Txt, useAuth } from '@libraryofages/auth';
import { dailyDateKey, type DocumentRef, type Work } from '@libraryofages/kit-core';
import { useDownloadsOptional } from '@libraryofages/downloads';
import { usePlayerOptional } from '@libraryofages/player';
import type { HomeSection, ShellTab } from './config';
import type { Catalogue, CatalogueEntry, CourseEntry, WorkAnswer, WorkUnit } from './content';
import { useShell } from './context';
import { forgetSignInReturn, signInReturnKey } from './signInReturn';
import { useDownloadedText } from './downloadedText';
import { AccountStore } from './Offer';
import { downloadId } from './content';
import { ConsumerCanonMap } from './ConsumerCanonMap';
import { CardCopy, CardLabel, CardTitle, ConsumerAction, ConsumerCard, ConsumerDocumentLink } from './ConsumerUI';
import { consumerDocumentPath, courseDetails, featuredCourses } from './consumer';
import { CourseProgressAction, CourseProgressSummary, getCourseProgress, useCourseActivity } from './CourseProgress';
import { documentRoute } from './route';
import { NavigationMenuButton } from './NativeNavigationEntry';
import { useNavigator } from './navigator/NavigatorProvider';
import { ListenButton, lessonLengthLabel, lessonListen } from './listen/ListenButton';

export const offlineMessage = 'Couldn’t connect. Check your internet connection and try again.';

/** Loading state that never unmounts a shown page on a refetch: `loading` is the first load only; errors are the server's sentence. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload(): void } {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load); loadRef.current = load;
  useEffect(() => {
    let live = true;
    loadRef.current().then(
      (data) => { if (live) setState({ data, error: null, loading: false }); },
      (e: unknown) => { if (live) setState((s) => ({ data: s.data, error: isOffline(e) ? offlineMessage : e instanceof Error ? e.message : String(e), loading: false })); },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export function Page({ children, testID, title, header, wide, keyboardShouldPersistTaps, menu = true }: {
  /** False under a header that has its own menu button. */
  menu?: boolean;
  children: ReactNode; testID: string; title?: string | null; header?: ReactNode; wide?: boolean; keyboardShouldPersistTaps?: 'handled';
}) {
  const s = useShell();
  const scroll = useRef<ScrollView>(null);
  const visit = s.browseVisit;
  useLayoutEffect(() => {
    if (!visit || Platform.OS !== 'web') return;
    const node = scroll.current?.getScrollableNode() as HTMLElement | undefined;
    if (!node) return;
    const offset = visit.position();
    let pending = offset > 0;
    const restore = () => {
      if (!pending) return;
      const limit = node.scrollHeight - node.clientHeight;
      // The catalogue initially renders its loading line. Wait for the list to arrive before restoring.
      if (limit <= 0) return;
      pending = false;
      node.scrollTop = Math.min(offset, limit);
    };
    const save = () => { if (!pending) visit.save(node.scrollTop); };
    if (!pending) node.scrollTop = 0;
    restore();
    const observer = pending && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(restore) : null;
    if (node.firstElementChild) observer?.observe(node.firstElementChild);
    node.addEventListener('scroll', save, { passive: true });
    return () => {
      observer?.disconnect();
      node.removeEventListener('scroll', save);
    };
  }, [visit]);
  return (
    <ScrollView ref={scroll} keyboardShouldPersistTaps={keyboardShouldPersistTaps} style={{ backgroundColor: s.theme.colors.background }}
      contentContainerStyle={[styles.page, wide && styles.widePage, { paddingTop: s.insets.top + 16 }]} testID={testID}>
      <View role={s.consumer ? 'main' : undefined} style={[styles.column, wide && styles.wideColumn]}>
        {!menu || (s.webReader && s.route.name !== 'read' && s.route.name !== 'document') ? null : <NavigationMenuButton />}
        {header}
        {title ? <Txt variant="title">{title}</Txt> : null}
        {children}
      </View>
    </ScrollView>
  );
}

function Failure({ error, onRetry, testID }: { error: string; onRetry?: () => void; testID: string }) {
  return (
    <Card testID={testID}>
      <Txt variant="error">{error}</Txt>
      {onRetry ? <Btn label="Try again" variant="secondary" onPress={onRetry} /> : null}
    </Card>
  );
}

/** One shared catalogue load per mount (the library section, the listen hero and the library tab read the same list). */
function useCatalogue() {
  const s = useShell();
  return useLoad<Catalogue>(() => s.content.catalogue(), [s.content]);
}

function ListeningLink({ collectionId }: { collectionId?: string }) {
  const { config, consumer, sharedBrowserReader } = useShell();
  const label = config.copy?.listeningTitle;
  if (!label || !sharedBrowserReader) return null;
  const path = collectionId ? `/listening?collection=${encodeURIComponent(collectionId)}` : '/listening';
  if (consumer) return <ConsumerAction link={{ href: path, label: collectionId ? 'Listen' : label, icon: 'headphones' }}
    tone="secondary" testID="shell-listening" />;
  return <Btn label={collectionId ? 'Listen' : label} variant="secondary" testID="shell-listening"
    onPress={() => window.location.assign(path)} />;
}

function matchesFind(query: string, ...fields: string[]) {
  const searchable = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
  const text = searchable(fields.join(' '));
  return searchable(query).split(/\s+/).every((word) => text.includes(word));
}

function FindField({ label, placeholder, value, onChange, empty }: {
  label: string; placeholder: string; value: string; onChange(value: string): void; empty: boolean;
}) {
  return <>
    <Field label={label} placeholder={placeholder} value={value} onChangeText={onChange} autoCapitalize="none"
      autoCorrect={false} returnKeyType="search" maxLength={120} testID="shell-find" />
    {empty ? <View accessibilityLiveRegion="polite" style={styles.section}>
      <Txt variant="muted">No matches found.</Txt>
      <Btn label="Clear search" variant="ghost" onPress={() => onChange('')} />
    </View> : null}
  </>;
}

export function LibrarySection({ limit, primary }: { limit?: number; primary?: boolean }) {
  const s = useShell();
  const cat = useCatalogue();
  if (cat.loading) return <Txt variant="muted" testID="shell-library-loading">Loading the library…</Txt>;
  if (!cat.data) return <Failure error={cat.error ?? 'The library could not be loaded.'} onRetry={cat.reload} testID="shell-library-error" />;
  if (primary && cat.data.sections?.length) {
    const find = s.route.name === 'tab' ? s.route.find ?? '' : '';
    const division = s.route.name === 'tab' ? s.route.section : undefined;
    const query = find.trim();
    const workTitles = new Map(cat.data.works.map((work) => [work.id, work.title]));
    const scoped = division && !query ? cat.data.sections.filter(section => section.id === division) : cat.data.sections;
    const sections = query ? scoped.map((section) => ({
      ...section,
      groups: section.groups.filter((group) => matchesFind(query, group.title, ...group.workIds.map((id) => workTitles.get(id) ?? ''))),
    })).filter((section) => section.groups.length > 0) : scoped;
    if (s.consumer) {
      const bookCount = cat.data.sections.reduce((count, section) => count + section.groups.length, 0);
      const groupedCount = cat.data.sections.flatMap(section => section.groups).filter(group => group.workIds.length > 1).length;
      return (
        <View style={styles.consumerMap} testID="shell-section-library">
          <ConsumerCard style={{ backgroundColor: s.consumer.colors.hero }}>
            <CardTitle light>{bookCount} canonical books · {cat.data.works.length} printed volumes</CardTitle>
            {groupedCount > 0 ? <CardCopy light>
              {groupedCount} {groupedCount === 1 ? 'book contains' : 'books contain'} more than one printed volume.
            </CardCopy> : null}
          </ConsumerCard>
          <FindField label="Find a book" placeholder="Book or volume title" value={find} empty={!sections.length}
            onChange={(value) => s.navigate({ name: 'tab', tab: 'library', find: value }, { replace: true })} />
          <ConsumerCanonMap catalogue={cat.data} sections={sections} division={division}
            choose={section => s.navigate({ name: 'tab', tab: 'library', section })} />
        </View>
      );
    }
    return (
      <View style={styles.contents} testID="shell-section-library">
        <ListeningLink />
        <FindField label="Find a book" placeholder="Book or volume title" value={find} empty={!sections.length}
          onChange={(value) => s.navigate({ name: 'tab', tab: 'library', find: value }, { replace: true })} />
        {sections.map((section) => (
          <View key={section.id} style={styles.section} testID={`shell-catalogue-section-${section.id}`}>
            <Txt variant="heading">{section.title}</Txt>
            {section.groups.map((group) => (
              <Row key={group.id} title={group.title} testID={`shell-collection-${group.id}`}
                onPress={() => s.navigate({ name: 'collection', groupId: group.id })} />
            ))}
          </View>
        ))}
      </View>
    );
  }
  const bible = s.route.name === 'tab' && s.route.section === 'bible' ? s.consumer?.bible : undefined;
  const works = bible ? cat.data.works.filter(work => work.id.startsWith(bible.prefix))
    : limit ? cat.data.works.slice(0, limit) : cat.data.works;
  return (
    <View style={styles.section} testID="shell-section-library">
      {bible ? <CardTitle>{bible.label}</CardTitle> : primary ? <ListeningLink /> : <Txt variant="heading">{s.config.copy?.libraryTitle ?? 'Library'}</Txt>}
      {works.map((w) => <Row key={w.id} title={w.title} onPress={() => s.navigate({ name: 'work', workId: w.id })} testID={`shell-work-${w.id}`} />)}
      {limit && cat.data.works.length > limit ? <Btn label="See the whole library" variant="ghost" onPress={() => s.navigate({ name: 'tab', tab: 'library' })} testID="shell-library-more" /> : null}
    </View>
  );
}

/** "Listen": the first work of the catalogue, its default edition's narration in the shared player. */
export function ListenHero() {
  const s = useShell();
  const player = usePlayerOptional();
  const cat = useCatalogue();
  const first: CatalogueEntry | null = cat.data?.works[0] ?? null;
  const work = useLoad<WorkAnswer | null>(() => (first ? s.content.work(first.id) : Promise.resolve(null)), [s.content, first?.id]);
  const [error, setError] = useState<string | null>(null);
  if (!first || !work.data) return cat.error || work.error ? <Failure error={(cat.error ?? work.error)!} testID="shell-listen-error" /> : null;
  const w = work.data.work;
  const listen = async () => {
    setError(null);
    try {
      const a = await s.content.audio(w.id, w.defaultEditionId);
      s.rememberOffers(a.offers);
      if (!a.playlist.tracks.length) { setError('There is no narration for this yet.'); return; }
      await player?.load(a.playlist);
      player?.play();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <Card testID="shell-section-listenHero">
      <Txt variant="label">Listen</Txt>
      <Txt variant="heading">{w.title}</Txt>
      <View style={styles.actions}>
        <Btn label="Listen" onPress={() => { void listen(); }} testID="shell-listen-play" />
        <Btn label="Read" variant="secondary" onPress={() => s.navigate({ name: 'read', workId: w.id, editionId: w.defaultEditionId, at: null })} testID="shell-listen-read" />
      </View>
      {error ? <Txt variant="error" testID="shell-listen-message">{error}</Txt> : null}
    </Card>
  );
}

function openSharedDocument(target: DocumentRef) {
  window.location.assign(consumerDocumentPath(target));
}

/** Today (kit feature `daily`): the client asks for its own calendar day; the server picks the item. */
export function DailySection({ primary = false }: { primary?: boolean } = {}) {
  const s = useShell();
  const date = dailyDateKey(new Date());
  const today = useLoad(() => s.content.daily(date), [s.content, date]);
  const target = today.data?.document;
  const native = s.hostPlatform !== 'web' && !!s.config.consumer?.nativeHome;
  const nativeDevotional = today.data?.devotional?.document ?? (target?.kind === 'devotional' ? target : undefined);
  const devotionalRoute = native && nativeDevotional ? documentRoute(nativeDevotional) : null;
  const learningRoute = native && today.data?.learning ? documentRoute(today.data.learning.document) : null;
  if (s.consumer) {
    const card = (
      <ConsumerCard testID="shell-section-daily">
        {today.data ? <>
          <CardLabel>{[today.data.dateLabel, today.data.occasion?.label].filter(Boolean).join(' · ')}</CardLabel>
          <CardTitle linked>{today.data.title}</CardTitle>
          {today.data.source?.reference ? <CardCopy>{today.data.source.reference}</CardCopy> : null}
          <CardLabel>Read devotional →</CardLabel>
        </> : <CardCopy>{today.error ?? 'Loading today’s reading…'}</CardCopy>}
        {!today.data && today.error ? <Btn label="Try again" variant="ghost" onPress={today.reload} /> : null}
      </ConsumerCard>
    );
    return target ? <ConsumerDocumentLink document={target} testID="shell-daily-read">{card}</ConsumerDocumentLink> : card;
  }
  return (
    <Card testID="shell-section-daily">
      {primary ? null : <Txt variant="label">Today</Txt>}
      {today.data ? (
        <>
          {today.data.dateLabel ? <Txt variant="muted">{today.data.dateLabel}</Txt> : null}
          <Txt variant="heading">{today.data.title}</Txt>
          {devotionalRoute ? <Btn label="Read devotional" onPress={() => s.navigate(devotionalRoute)} testID="shell-daily-read" />
            : target && s.sharedBrowserReader ? <Btn label="Read devotional" onPress={() => openSharedDocument(target)} testID="shell-daily-read" /> : null}
          {learningRoute ? <Btn label="Daily Learning" variant="secondary" onPress={() => s.navigate(learningRoute)} testID="shell-daily-learning" /> : null}
        </>
      ) : today.loading ? <Txt variant="muted">Loading today's reading…</Txt> : <Txt variant="muted" testID="shell-daily-message">{today.error}</Txt>}
    </Card>
  );
}

/** Courses (kit feature `courses`): the vertical's course list from the content API. */
export function CoursesSection() {
  const s = useShell();
  const courses = useLoad<CourseEntry[]>(() => s.content.courses(), [s.content]);
  const activity = useCourseActivity();
  const compact = useWindowDimensions().width < 760;
  const canOpenCourse = s.sharedBrowserReader || (s.hostPlatform !== 'web' && !!s.config.consumer?.nativeHome);
  if (s.consumer && courses.data) {
    const ordered = featuredCourses(courses.data, s.consumer.firstCourse);
    const [first, ...remaining] = ordered;
    const showCourse = (id: string) => s.navigate({ name: 'course', courseId: id });
    return (
      <View style={styles.contents} testID="shell-section-courses">
        {first ? <ConsumerCard testID={`shell-course-${first.id}`}>
          <CardLabel>Start here</CardLabel>
          <CardTitle>{first.title}</CardTitle>
          {first.summary ? <CardCopy>{first.summary}</CardCopy> : null}
          {courseDetails(first) ? <CardCopy>{courseDetails(first)}</CardCopy> : null}
          <CourseCardProgress course={first} activity={activity} />
          <ConsumerAction link={{ label: 'Open the course', href: `/courses/${first.id}` }} tone="secondary" />
        </ConsumerCard> : null}
        <View style={[styles.courseGrid, !compact && styles.courseGridDesktop]}>
          {remaining.map(course => (
            <View key={course.id} style={compact ? undefined : styles.courseTile}>
              <ConsumerCard style={styles.fill}>
                <Pressable accessibilityRole="link" accessibilityLabel={course.title}
                  testID={`shell-course-${course.id}`} onPress={() => showCourse(course.id)}>
                  <CardTitle>{course.title}</CardTitle>
                  {courseDetails(course) ? <CardCopy>{courseDetails(course)}</CardCopy> : null}
                  {course.access?.label ? <CardCopy>{course.access.label}</CardCopy> : null}
                </Pressable>
                <CourseCardProgress course={course} activity={activity} />
              </ConsumerCard>
            </View>
          ))}
        </View>
      </View>
    );
  }
  return (
    <View style={styles.section} testID="shell-section-courses">
      <Txt variant="heading">Courses</Txt>
      {courses.data ? courses.data.map((c) => <View key={c.id}>
        <Row title={c.title} testID={`shell-course-${c.id}`}
          onPress={canOpenCourse ? () => s.navigate({ name: 'course', courseId: c.id }) : undefined} />
        <CourseCardProgress course={c} activity={activity} action={canOpenCourse} />
      </View>)
        : courses.loading ? <Txt variant="muted">Loading courses…</Txt> : <Txt variant="muted" testID="shell-courses-message">{courses.error}</Txt>}
    </View>
  );
}

function CourseCardProgress({ course, activity, action = true }: {
  course: CourseEntry; activity: ReturnType<typeof useCourseActivity>; action?: boolean;
}) {
  const progress = getCourseProgress(course, activity);
  return <>
    <CourseProgressSummary progress={progress} />
    {action && progress.started ? <CourseProgressAction course={course} progress={progress} /> : null}
  </>;
}

export function CourseScreen({ courseId }: { courseId: string }) {
  const s = useShell();
  const result = useLoad(() => s.content.course(courseId), [s.content, courseId]);
  const course = result.data?.course;
  const activity = useCourseActivity();
  const progress = course ? getCourseProgress(course, activity) : null;
  const native = s.hostPlatform !== 'web' && !!s.config.consumer?.nativeHome;
  const listenEverywhere = !!useNavigator();
  const aquinasNative = native && s.config.key === 'aquinas';
  useEffect(() => { if (result.data) s.rememberOffers(result.data.offers); }, [result.data, s]);
  const back = () => {
    if (!s.back()) s.navigate({ name: 'tab', tab: 'courses' }, { replace: true });
  };
  return (
    <Page testID="shell-screen-course" title={course?.title}
      header={<View style={styles.back}><Btn label="Courses" variant="ghost" onPress={back} /></View>}>
      {result.loading ? <Txt variant="muted">Loading…</Txt>
        : !course ? <Failure error={result.error ?? 'This course is unavailable.'} onRetry={result.reload} testID="shell-course-error" />
        : <>
          {course.summary ? <Txt>{course.summary}</Txt> : null}
          {progress ? <>
            <CourseProgressSummary progress={progress} />
            <CourseProgressAction course={course} progress={progress} />
          </> : null}
          {course.lessons.map(lesson => {
            const status = progress?.completed.has(lesson.id) ? 'Completed'
              : progress?.started && progress.current?.id === lesson.id ? 'Current module'
              : activity.has(lesson.id) ? 'Started' : null;
            if (s.consumer) return <ConsumerDocumentLink key={lesson.id} document={lesson.document} testID={`shell-lesson-${lesson.id}`}
              style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px', padding: '12px 0',
                borderBottom: `1px solid ${s.theme.colors.border}` }}>
              <View style={styles.lessonDetails}>
                <Txt>{lesson.title}</Txt>
                {lesson.access.label ? <Txt variant="muted">{lesson.access.label}</Txt> : null}
                {status ? <Txt variant="muted">{status}</Txt> : null}
              </View>
              <View style={styles.lessonAction}><CardLabel>Open lesson →</CardLabel></View>
            </ConsumerDocumentLink>;
            const route = native || s.webReader ? documentRoute(lesson.document) : null;
            let open: (() => void) | undefined;
            if (aquinasNative && lesson.access.state === 'locked') open = () => s.showOffer(lesson.access.offerKey ?? null);
            else if (route) open = () => s.navigate(route);
            else if (s.sharedBrowserReader) open = () => openSharedDocument(lesson.document);
            else if (lesson.access.state === 'locked') open = () => s.showOffer(lesson.access.offerKey ?? null);
            if (aquinasNative) return <Row key={lesson.id} title={lesson.title}
              subtitle={[status, lesson.access.state === 'locked' ? '🔒 Premium' : lessonLengthLabel(course, lesson)].filter(Boolean).join(' · ') || undefined}
              testID={`shell-lesson-${lesson.id}`} onPress={open} />;
            if (listenEverywhere) {
              // Chunk 9c: every lesson carries Listen (the paywall entry) and, when narrated, its length.
              const length = lessonLengthLabel(course, lesson);
              const info = lessonListen(course, lesson);
              return <View key={lesson.id} style={styles.lessonListen} testID={`shell-lesson-${lesson.id}-row`}>
                <Row title={lesson.title} subtitle={[status, lesson.access.label, info.state === 'notNarrated' ? 'Not narrated yet' : length].filter(Boolean).join(' · ') || undefined}
                  testID={`shell-lesson-${lesson.id}`} onPress={open} />
                <ListenButton target={{ kind: 'document', document: lesson.document }} info={info} follow={false}
                  accessibilityLabel={`Listen to ${lesson.title}`} testID={`shell-lesson-${lesson.id}-listen`} />
              </View>;
            }
            return <Row key={lesson.id} title={lesson.title} subtitle={[status, lesson.access.label].filter(Boolean).join(' · ') || undefined}
              testID={`shell-lesson-${lesson.id}`} onPress={open} />;
          })}
        </>}
    </Page>
  );
}

export function AccountSection() {
  const s = useShell();
  const auth = useAuth();
  return (
    <Card testID="shell-section-account">
      <Txt variant="label">Account</Txt>
      {auth.status === 'signed-in' && auth.user
        ? <Txt testID="shell-account-signed-in">Signed in as {auth.user.email}</Txt>
        : <Btn label="Sign in" variant="secondary" onPress={() => s.navigate({ name: 'tab', tab: 'account' })} testID="shell-account-sign-in" />}
    </Card>
  );
}

const SECTIONS: Record<HomeSection, () => ReactNode> = {
  listenHero: () => <ListenHero />,
  library: () => <LibrarySection limit={8} />,
  daily: () => <DailySection />,
  courses: () => <CoursesSection />,
  account: () => <AccountSection />,
};

export function TabScreen({ tab }: { tab: Exclude<ShellTab, 'account'> }) {
  const s = useShell();
  if (tab === 'home') {
    return (
      <Page testID="shell-screen-home" title={s.config.identity.name}>
        {s.config.copy?.tagline ? <Txt variant="muted">{s.config.copy.tagline}</Txt> : null}
        {s.config.shell.home.map((sec) => <View key={sec}>{SECTIONS[sec]()}</View>)}
      </Page>
    );
  }
  if (tab === 'library') return <Page wide={!!s.consumer} testID="shell-screen-library"
    title={s.consumer?.panels.some(panel => panel.kind === 'map') ? undefined : s.config.copy?.libraryTitle ?? 'Library'}><LibrarySection primary /></Page>;
  if (tab === 'listen') return <Page testID="shell-screen-listen" title="Listen"><ListenHero /><LibrarySection /></Page>;
  if (tab === 'daily') return <Page testID="shell-screen-daily" title="Today"><DailySection primary /></Page>;
  return <Page wide={!!s.consumer} testID="shell-screen-courses" title="Courses"><CoursesSection /></Page>;
}

export function CollectionScreen({ groupId }: { groupId: string }) {
  const s = useShell();
  const cat = useCatalogue();
  const group = cat.data?.sections?.flatMap((section) => section.groups).find((entry) => entry.id === groupId);
  const works = new Map(cat.data?.works.map((work) => [work.id, work.title]));
  const back = () => {
    const tab = s.config.shell.tabs.includes('library') ? 'library' : s.config.shell.tabs[0];
    if (s.consumer) s.navigate({ name: 'tab', tab });
    else if (!s.back()) s.navigate({ name: 'tab', tab }, { replace: true });
  };
  if (group?.workIds.length === 1) return <WorkScreen workId={group.workIds[0]} collectionId={groupId} />;
  return (
    <Page testID="shell-screen-collection" title={group?.title}
      header={<View style={styles.back}><Btn label={s.config.copy?.libraryTitle ?? 'Library'} variant="ghost" onPress={back} /></View>}>
      {cat.loading ? <Txt variant="muted">Loading…</Txt>
        : cat.error ? <Failure error={cat.error} onRetry={cat.reload} testID="shell-collection-error" />
        : !group ? <Txt variant="error">This collection is unavailable.</Txt>
        : <>
          <ListeningLink collectionId={groupId} />
          {group.workIds.map((id) => <Row key={id} title={works.get(id)!}
              onPress={() => s.navigate({ name: 'work', workId: id })} testID={`shell-work-${id}`} />)}
        </>}
    </Page>
  );
}

function findUnit(units: readonly WorkUnit[], path: string): WorkUnit | undefined {
  for (const entry of units) {
    if (entry.path === path) return entry;
    const found = findUnit(entry.children, path);
    if (found) return found;
  }
  return undefined;
}

async function openWorkContents(load: (unit?: string) => Promise<WorkAnswer>, unit: string | undefined) {
  const root = await load();
  if (!unit) return root;
  const selected = findUnit(root.units ?? [], unit);
  if (!selected) throw new Error('This section is unavailable.');
  return selected.children.length ? { ...root, units: [selected] } : load(unit);
}

/** The title page renders an API table of contents when present, or the regular edition picker. */
export function WorkScreen({ workId, unit, collectionId }: { workId: string; unit?: string; collectionId?: string }) {
  const s = useShell();
  const answer = useLoad<WorkAnswer>(() => openWorkContents((selected) => s.content.work(workId, selected), unit), [s.content, workId, unit]);
  const [editionsOpen, setEditionsOpen] = useState(false);
  useEffect(() => { if (answer.data) s.rememberOffers(answer.data.offers); }, [answer.data, s]);
  if (answer.loading) return <Page testID="shell-screen-work-loading"><Txt variant="muted">Loading…</Txt></Page>;
  if (!answer.data) return <Page testID="shell-screen-work-error"><Failure error={answer.error ?? 'This book could not be loaded.'} onRetry={answer.reload} testID="shell-work-error" /></Page>;
  const work = answer.data.work;
  const selected = unit ? answer.data.units?.[0] : null;
  const contents = selected?.children ?? answer.data.units;
  if (contents?.length) {
    const find = s.route.name === 'work' ? s.route.find ?? '' : '';
    const query = find.trim();
    const canFind = !!find || contents.length > 12 || contents.some((entry) => entry.children.length);
    const items = query ? contents.flatMap((entry) => matchesFind(query, entry.title, entry.path)
      ? [entry] : entry.children.filter((child) => matchesFind(query, child.title, child.path))) : contents;
    const exact = query ? items.find((entry) => entry.path.toLowerCase() === query.toLowerCase()) : undefined;
    const visibleItems = exact ? [exact] : items;
    const back = () => {
      if (s.back()) return;
      if (unit) s.navigate({ name: 'work', workId }, { replace: true });
      else s.navigate({ name: 'tab', tab: s.config.shell.tabs[0] });
    };
    return (
      <Page testID="shell-screen-work" title={selected?.title ?? work.title}
        header={<View style={styles.back}><Btn label="Back" variant="ghost" onPress={back} testID="shell-work-back" /></View>}>
        {!unit && <ListeningLink />}
        {canFind ? <FindField label="Find in contents" placeholder="Title or reference" value={find} empty={!visibleItems.length}
          onChange={(value) => s.navigate({ name: 'work', workId, unit, find: value }, { replace: true })} /> : null}
        {visibleItems.map((entry) => (
          <Row key={entry.path} title={entry.title} subtitle={query ? entry.path : undefined} testID={`shell-unit-${entry.path}`}
            onPress={() => s.navigate(entry.children.length || entry.articleCount !== undefined
              ? { name: 'work', workId, unit: entry.path }
              : { name: 'read', workId, editionId: work.defaultEditionId, unit: entry.path, at: null })} />
        ))}
      </Page>
    );
  }
  const contentFirst = !!s.config.copy?.libraryTitle;
  const summary = contentFirst ? work.editions.find((edition) => edition.kind === 'summary' && edition.id !== work.defaultEditionId) : null;
  const read = (editionId: string) => s.navigate({ name: 'read', workId: work.id, editionId, at: null });
  const showEditions = !contentFirst || editionsOpen;
  const editionLabel = s.config.features.downloads ? 'Editions and downloads' : 'Editions';
  const back = <Btn label="Back" variant="ghost" onPress={() => { if (!s.back()) s.navigate({ name: 'tab', tab: s.config.shell.tabs[0] }); }} testID="shell-work-back" />;
  return (
    <Page testID="shell-screen-work" title={work.title} header={contentFirst ? <View style={styles.back}>{back}</View> : null}>
      {contentFirst ? null : back}
      <Btn label="Read" onPress={() => read(work.defaultEditionId)} testID="shell-work-read" />
      {collectionId ? <ListeningLink collectionId={collectionId} /> : null}
      {summary ? <Btn label="Read summary" variant="secondary" onPress={() => read(summary.id)} testID="shell-work-summary" /> : null}
      {contentFirst ? <Btn label={editionsOpen ? `Hide ${editionLabel.toLowerCase()}` : editionLabel} variant="ghost"
        onPress={() => setEditionsOpen((open) => !open)} testID="shell-work-editions" /> : <Txt variant="heading">Editions</Txt>}
      {showEditions ? work.editions.map((e) => <EditionRow key={e.id} work={work} edition={e} />) : null}
    </Page>
  );
}

function EditionRow({ work, edition }: { work: Work; edition: Work['editions'][number] }) {
  const s = useShell();
  const downloads = useDownloadsOptional();
  const id = downloadId(work.id, edition.id);
  const item = downloads?.items().find((i) => i.id === id && i.kind === 'text') ?? null;
  const { download } = useDownloadedText();
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<void> | undefined) => {
    setError(null);
    void Promise.resolve(action()).catch((e: unknown) => setError(isOffline(e) ? offlineMessage : e instanceof Error ? e.message : String(e)));
  };
  return (
    <Card testID={`shell-edition-${edition.id}`}>
      <Pressable onPress={() => s.navigate({ name: 'read', workId: work.id, editionId: edition.id, at: null })} accessibilityRole="button" testID={`shell-edition-open-${edition.id}`}>
        <Text style={{ color: s.theme.colors.text, fontFamily: s.theme.fonts.serif, fontSize: 17 }}>{edition.label}</Text>
        {edition.description ? <Txt variant="muted">{edition.description}</Txt> : null}
      </Pressable>
      {s.config.features.downloads && downloads ? (
        item ? <>
          <Txt variant="muted" testID={`shell-download-state-${edition.id}`}>{item.state === 'ready' ? 'Downloaded'
            : item.state === 'failed' ? 'The download did not finish.' : `Download: ${item.state}`}</Txt>
          {item.state === 'failed' ? <Btn label="Try again" variant="secondary" testID={`shell-download-retry-${edition.id}`} onPress={() => run(() => download(work.id, edition.id, item.key))} /> : null}
          <Btn label="Delete download" variant="ghost" testID={`shell-download-delete-${edition.id}`} onPress={() => run(() => downloads.remove(item.key))} />
        </> : <Btn label="Download" variant="secondary" testID={`shell-download-${edition.id}`} onPress={() => run(() => download(work.id, edition.id))} />
      ) : null}
      {error ? <Txt variant="error">{error}</Txt> : null}
    </Card>
  );
}

export function AccountScreen() {
  const s = useShell();
  const auth = useAuth();
  useEffect(() => {
    if (!s.sharedBrowserReader || auth.status !== 'signed-in') return;
    const key = signInReturnKey(s.config.key);
    const path = window.sessionStorage.getItem(key);
    if (!path) return;
    window.sessionStorage.removeItem(key);
    const target = new URL(path, window.location.origin);
    if (target.origin === window.location.origin && /^(?:\/upgrade|\/listening|\/read(?:-document)?\/[^/]+\/[^/]+)$/.test(target.pathname)) {
      window.location.replace(target.pathname + target.search);
    }
  }, [auth.status, s.config.key, s.sharedBrowserReader]);
  const legal = s.config.legal;
  const guestBrand = auth.status === 'signed-out' ? s.config.consumer?.name : undefined;
  const colors = s.theme.colors;
  const closeSignIn = () => {
    if (s.sharedBrowserReader) forgetSignInReturn(s.config.key);
    auth.closeAuth();
    if (!s.back()) s.navigate({ name: 'tab', tab: s.config.shell.tabs[0] }, { replace: true });
  };
  return (
    <>
      <Page testID="shell-screen-account" title={guestBrand ? null : 'Account'}>
        {auth.status === 'restoring' ? <Txt variant="muted">…</Txt> : auth.status === 'signed-in' ? <ManageAccount />
          : guestBrand ? null : <SignInFlow kv={s.kv} />}
        {s.billing ? <AccountStore /> : null}
        <View style={[styles.actions, guestBrand && styles.guestAccountLinks]}>
          <Btn label="Privacy" variant="ghost" onPress={() => { void Linking.openURL(legal.privacy); }} testID="shell-legal-privacy" />
          <Btn label="Terms" variant="ghost" onPress={() => { void Linking.openURL(legal.terms); }} testID="shell-legal-terms" />
          <Btn label="Help" variant="ghost" onPress={() => { void Linking.openURL(legal.support); }} testID="shell-legal-support" />
        </View>
      </Page>
      {guestBrand ? (
        <Modal transparent animationType="fade" visible onRequestClose={closeSignIn}>
          <View style={styles.guestAccountBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={closeSignIn} accessible={false} />
            <View accessibilityViewIsModal testID="shell-signin-modal" style={[styles.guestAccountPanel, { backgroundColor: Platform.OS === 'web' ? '#fff' : colors.surface }]}>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.guestAccountBody}>
                <SignInFlow kv={s.kv} brandHeading={guestBrand} />
              </ScrollView>
              <Pressable accessibilityRole="button" accessibilityLabel="Close sign-in" onPress={closeSignIn} style={styles.guestAccountClose} testID="shell-signin-close">
                <Txt variant="muted" style={styles.guestAccountCloseText}>×</Txt>
              </Pressable>
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

export function MagicLinkScreen({ token }: { token: string }) {
  const s = useShell();
  return (
    <Page testID="shell-screen-magic-link">
      <MagicLinkLanding token={token} onDone={() => s.navigate({ name: 'tab', tab: s.config.shell.tabs.includes('account') ? 'account' : s.config.shell.tabs[0] }, { replace: true })} />
    </Page>
  );
}

export function PasswordSetupRoute({ token, email }: { token: string; email: string | null }) {
  const s = useShell();
  return (
    <Page testID="shell-screen-password-setup">
      <PasswordSetupScreen token={token} email={email ?? ''} onDone={() => s.navigate({ name: 'tab', tab: s.config.shell.tabs.includes('account') ? 'account' : s.config.shell.tabs[0] }, { replace: true })} />
    </Page>
  );
}

const styles = StyleSheet.create({
  lessonDetails: { flexBasis: 230, flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 4 },
  lessonAction: { flexShrink: 0 },
  lessonListen: { gap: 6, paddingBottom: 8 },
  page: { flexGrow: 1, padding: 20, alignItems: 'center' },
  widePage: { paddingHorizontal: 18, paddingBottom: 42 },
  column: { width: '100%', maxWidth: 560, gap: 14 },
  wideColumn: { maxWidth: 1084, gap: 16 },
  contents: { gap: 24 },
  consumerMap: { gap: 13 },
  back: { alignSelf: 'flex-start' },
  section: { gap: 6 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  guestAccountBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  guestAccountPanel: { width: '100%', maxWidth: 384, maxHeight: '100%', borderRadius: 16, overflow: 'hidden' },
  guestAccountBody: { paddingHorizontal: 24, paddingTop: 32, paddingBottom: 24 },
  guestAccountClose: { position: 'absolute', top: 4, right: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  guestAccountCloseText: { fontSize: 23 },
  guestAccountLinks: { justifyContent: 'center' },
  fill: { flex: 1 },
  courseGrid: { gap: 12 },
  courseGridDesktop: { flexDirection: 'row', flexWrap: 'wrap' },
  courseTile: { width: '32%', minWidth: 222, flexGrow: 1 },
});
