import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Btn, Field, Txt } from '@libraryofages/auth';
import type { CatalogueEntry, WorkAnswer, WorkUnit } from './content';
import { useShell } from './context';
import { documentRoute, type Route } from './route';
import { useLoad } from './screens';
import { CourseProgressAction, CourseProgressSummary, getCourseProgress, useCourseActivity } from './CourseProgress';

type Choose = (route: Route) => void;

function matches(query: string, ...values: string[]) {
  const lower = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const haystack = lower(values.join(' '));
  return lower(query.trim()).split(/\s+/).every((word) => haystack.includes(word));
}

function MenuRow({ title, subtitle, selected, expanded, onPress, depth = 0, testID }: {
  title: string;
  subtitle?: string | null;
  selected?: boolean;
  expanded?: boolean;
  onPress: () => void;
  depth?: number;
  testID?: string;
}) {
  const { theme: { colors } } = useShell();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, expanded }} onPress={onPress}
    testID={testID} style={[styles.row, {
      borderBottomColor: colors.border,
      paddingLeft: 9 + depth * 14,
      backgroundColor: selected ? colors.selected ?? colors.background : undefined,
    }]}>
    <View style={styles.rowText}>
      <Txt>{title}</Txt>
      {subtitle ? <Txt variant="muted">{subtitle}</Txt> : null}
    </View>
    <Txt variant="muted">{expanded === undefined ? '›' : expanded ? '−' : '+'}</Txt>
  </Pressable>;
}

function ListState({ error, retry, busy }: { error: string | null; retry(): void; busy: string }) {
  return <View accessibilityLiveRegion="polite" style={styles.status}>
    <Txt variant={error ? 'error' : 'muted'}>{error ?? busy}</Txt>
    {error ? <Btn label="Try again" variant="ghost" onPress={retry} /> : null}
  </View>;
}

export function NativeCatalogueList({ onChoose, active = true, find, section: selectedSection, onFindChange, onSectionChange }: {
  onChoose: Choose;
  active?: boolean;
  find?: string;
  section?: string;
  onFindChange?: (value: string) => void;
  onSectionChange?: (value: string | undefined) => void;
}) {
  const { config, content, route, rememberOffers, theme: { colors } } = useShell();
  const catalogue = useLoad(() => content.catalogue(), [content]);
  const [localQuery, setLocalQuery] = useState('');
  const query = onFindChange ? find ?? '' : localQuery;
  const setQuery = onFindChange ?? setLocalQuery;
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ work: CatalogueEntry; message: string } | null>(null);
  const request = useRef(0);
  useEffect(() => {
    setPending(null);
    setError(null);
    return () => { request.current += 1; };
  }, [active, content]);

  const chooseWork = async (work: CatalogueEntry) => {
    const version = ++request.current;
    setPending(work.id);
    setError(null);
    try {
      const answer = await content.work(work.id);
      if (version !== request.current) return;
      rememberOffers(answer.offers);
      onChoose({ name: 'read', workId: answer.work.id, editionId: answer.work.defaultEditionId, at: null });
    } catch (failure) {
      if (version === request.current) setError({ work, message: failure instanceof Error ? failure.message : 'Could not open this book.' });
    } finally {
      if (version === request.current) setPending(null);
    }
  };
  const activeWork = route.name === 'read' || route.name === 'work' ? route.workId : null;
  if (!catalogue.data) return <ListState error={catalogue.error} retry={catalogue.reload} busy="Loading the catalogue…" />;

  if (config.key === 'aquinas') {
    const work = catalogue.data.works.find((entry) => entry.id === 'bk_summa-theologiae');
    return work ? <SummaList work={work} onChoose={onChoose} query={query} setQuery={setQuery} /> : <Txt variant="muted">The Summa is unavailable.</Txt>;
  }

  const drawWork = (work: CatalogueEntry, depth = 0, title = work.title) => <MenuRow key={work.id} title={title} depth={depth}
    selected={work.id === activeWork} subtitle={pending === work.id ? 'Opening…' : null}
    onPress={() => { void chooseWork(work); }} testID={`native-navigation-work-${work.id}`} />;
  const works = new Map(catalogue.data.works.map((work) => [work.id, work]));
  const sections = catalogue.data.sections ?? [];
  const scoped = selectedSection && !query.trim() ? sections.filter(({ id }) => id === selectedSection) : sections;
  const visibleSections = scoped.map((section) => ({
    ...section,
    groups: section.groups.filter((group) => group.workIds.length && matches(query, group.title, ...group.workIds.map((id) => works.get(id)?.title ?? ''))),
  })).filter((section) => section.groups.length);
  const flat = sections.length ? [] : catalogue.data.works.filter((work) => matches(query, work.title));

  return <View style={styles.list} testID="native-navigation-catalogue">
    <Field label="Find a book" hideLabel placeholder="Book or volume title" testID="native-navigation-search"
      value={query} onChangeText={setQuery} autoCorrect={false} maxLength={120} />
    {onSectionChange && sections.length > 0 && !query.trim() ? <View style={styles.filters}>
      {[{ id: undefined, title: 'All books' }, ...sections].map(({ id, title }) =>
        <Pressable key={id ?? 'all'} accessibilityRole="button" accessibilityState={{ selected: id === selectedSection }}
          style={[styles.filter, { borderColor: colors.border, backgroundColor: id === selectedSection ? colors.selected ?? colors.background : undefined }]}
          onPress={() => onSectionChange(id)}>
          <Txt>{title}</Txt>
        </Pressable>)}
    </View> : null}
    {error ? <ListState error={error.message} retry={() => { void chooseWork(error.work); }} busy="" /> : null}
    {visibleSections.map((section) => <View key={section.id}>
      <Txt variant="heading">{section.title}</Txt>
      {section.groups.map((group) => {
        const [first] = group.workIds;
        if (group.workIds.length === 1) return drawWork(works.get(first)!, 0, group.title);
        const selected = activeWork !== null && group.workIds.includes(activeWork);
        const open = openGroups[group.id] ?? selected;
        return <View key={group.id}>
          <MenuRow title={group.title} selected={selected} expanded={open}
            testID={`native-navigation-group-${group.id}`}
            onPress={() => setOpenGroups((last) => ({ ...last, [group.id]: !open }))} />
          {open && group.workIds.map((id) => drawWork(works.get(id)!, 1))}
        </View>;
      })}
    </View>)}
    {flat.map((work) => drawWork(work))}
    {!visibleSections.length && !flat.length ? <Txt variant="muted">No books match your search.</Txt> : null}
  </View>;
}

function SummaList({ work, onChoose, query, setQuery }: {
  work: CatalogueEntry;
  onChoose: Choose;
  query: string;
  setQuery(value: string): void;
}) {
  const { content, route, rememberOffers, config, showOffer } = useShell();
  const root = useLoad(() => content.work(work.id), [content, work.id]);
  const current = (route.name === 'read' || route.name === 'work') && route.workId === work.id ? route.unit : undefined;
  const currentPart = current?.split('.')[0] ?? null;
  const currentQuestion = current?.split('.').slice(0, 2).join('.') ?? null;
  const [openPart, setOpenPart] = useState<string | null>(currentPart);
  const [openQuestion, setOpenQuestion] = useState<string | null>(currentQuestion);
  if (!root.data) return <ListState error={root.error} retry={root.reload} busy="Loading the Summa…" />;

  const { offers, units: parts = null, work: summa } = root.data;
  const normalized = query.trim().toLowerCase();
  const articleReference = /^(.*\.\d+)\.\d+$/.exec(normalized)?.[1];
  const questionReference = /^[-ivxlcdm]+\.\d+$/.test(normalized) ? normalized : undefined;
  const found = (parts ?? []).map((part) => ({
    part,
    questions: part.children.filter((question) => articleReference || questionReference
      ? question.path.toLowerCase() === (articleReference ?? questionReference)
      : matches(query, part.title, question.title, question.path)),
  })).filter(({ questions }) => questions.length);
  const exactParent = articleReference ? found[0]?.questions[0] : undefined;
  const openArticle = (article: WorkUnit) => {
    rememberOffers(offers);
    onChoose({ name: 'read', workId: work.id, editionId: summa.defaultEditionId, unit: article.path, at: null });
  };

  return <View style={styles.list} testID="native-navigation-summa">
    <Field label="Find a Summa question or reference" hideLabel placeholder="Question or reference, e.g. I.2.3"
      testID="native-navigation-search" autoCorrect={false} autoCapitalize="none" maxLength={120}
      value={query} onChangeText={setQuery} />
    {exactParent ? <SummaArticles key={exactParent.path} workId={work.id} question={exactParent} current={current}
      reference={normalized} openArticle={openArticle} /> : found.map(({ part, questions }) => {
      const expanded = Boolean(normalized || openPart === part.path);
      return <View key={part.path}>
        <MenuRow title={part.title} expanded={expanded} selected={part.path === currentPart}
          testID={`native-navigation-part-${part.path}`} onPress={() => {
            if (normalized) setQuery('');
            setOpenPart(normalized || openPart !== part.path ? part.path : null);
          }} />
        {expanded && questions.map((question) => <View key={question.path}>
          <MenuRow title={question.title} subtitle={question.path} depth={1} expanded={openQuestion === question.path}
            selected={question.path === currentQuestion} testID={`native-navigation-question-${question.path}`}
            onPress={() => setOpenQuestion((open) => open === question.path ? null : question.path)} />
          {openQuestion === question.path ? <SummaArticles workId={work.id} question={question} current={current} openArticle={openArticle} /> : null}
        </View>)}
      </View>;
    })}
    {!found.length ? <Txt variant="muted">{articleReference ? 'No article matches that reference.' : 'No questions match your search.'}</Txt> : null}
  </View>;
}

function SummaArticles({ workId, question, current, reference, openArticle }: {
  workId: string;
  question: WorkUnit;
  current?: string;
  reference?: string;
  openArticle(article: WorkUnit): void;
}) {
  const { content } = useShell();
  const articles = useLoad<WorkAnswer>(() => content.work(workId, question.path), [content, workId, question.path]);
  const data = articles.data?.units?.find((unit) => unit.path === question.path);
  if (!data) return <ListState error={articles.error} retry={articles.reload}
    busy={articles.loading ? 'Loading articles…' : 'No articles are available.'} />;
  const shown = reference ? data.children.filter((article) => article.path.toLowerCase() === reference) : data.children;
  return shown.length ? <>{shown.map((article) => <MenuRow key={article.path} title={article.title}
    subtitle={article.path} depth={reference ? 0 : 2} selected={article.path === current}
    testID={`native-navigation-article-${article.path}`} onPress={() => openArticle(article)} />)}</> :
    <Txt variant="muted">{reference ? 'No article matches that reference.' : 'No articles are available.'}</Txt>;
}

export function NativeCourseList({ courseId, onChoose }: { courseId: string; onChoose: Choose }) {
  const { content, route, rememberOffers, config, showOffer } = useShell();
  const course = useLoad(() => content.course(courseId), [content, courseId]);
  const answer = course.data?.course.id === courseId ? course.data : null;
  const activity = useCourseActivity();
  if (!answer) return <ListState error={course.error} retry={course.reload} busy="Loading lessons…" />;
  const progress = getCourseProgress(answer.course, activity);
  return <View style={styles.list} testID="native-navigation-course">
    <Txt variant="heading">{answer.course.title}</Txt>
    <CourseProgressSummary progress={progress} />
    <CourseProgressAction course={answer.course} progress={progress} onOpen={onChoose} />
    {!answer.course.lessons.length ? <Txt variant="muted">No lessons are available.</Txt> : null}
    {answer.course.lessons.map((lesson) => {
      const destination = documentRoute(lesson.document);
      if (!destination) return null;
      const status = progress.completed.has(lesson.id) ? 'Completed' : progress.started && progress.current?.id === lesson.id ? 'Current module' : null;
      return <MenuRow key={lesson.id} title={lesson.title} subtitle={[status, lesson.access.label].filter(Boolean).join(' · ') || undefined}
        selected={route.name === 'document' && route.kind === 'lesson' && route.id === destination.id}
        testID={`native-navigation-lesson-${lesson.id}`} onPress={() => {
          rememberOffers(answer.offers);
          if (config.key === 'aquinas' && lesson.access.state === 'locked') showOffer(lesson.access.offerKey ?? null);
          else onChoose(destination);
        }} />;
    })}
  </View>;
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, minHeight: 44, paddingHorizontal: 9, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 48, paddingRight: 9, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1 },
  status: { gap: 8, paddingVertical: 8 },
});
