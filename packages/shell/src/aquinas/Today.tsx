import { useEffect, useState, type ReactNode } from 'react';
import { AppState, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { dailyDateKey } from '@libraryofages/kit-core';
import { useShell } from '../context';
import { useLoad } from '../screens';
import { useNavigator } from '../navigator/NavigatorProvider';
import { placeNode } from '../navigator/placeMemory';
import { routeForNode } from '../navigator/routes';
import { useNavigationMenu, NavigationMenuButton } from '../NativeNavigationEntry';
import { documentRoute, type Route } from '../route';
import type { DailyPart } from '../content';
import { observance } from './calendar';

type Kind = 'learning' | 'devotional';
const kinds: Kind[] = ['learning', 'devotional'];
const names = { learning: 'Daily Learning', devotional: 'Daily Devotional' };
const archives = { learning: 'Previous lessons', devotional: 'Previous devotionals' };
const colors: Record<string, string> = {
  violet: '#925ab4', green: '#408059', white: '#fffdf2', red: '#c43839', rose: '#d66d91',
};
const seasons: Record<string, string> = {
  Advent: 'Watch and prepare for the coming of Christ.',
  Christmas: 'Celebrate the birth of Jesus and his revelation to the nations.',
  'Ordinary Time': 'Follow Christ in his teaching, healings and daily encounters.',
  Lent: 'Return to God through prayer, fasting and almsgiving.',
  'Easter Triduum': 'From the evening of Holy Thursday through Easter Sunday, enter the Passion and Resurrection.',
  Easter: 'Celebrate the risen Christ for fifty days through Pentecost.',
};
const civil = (iso: string) => new Date(iso + 'T12:00:00');
const fullDate = (iso: string) => civil(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

export function useLocalDay() {
  const [today, set] = useState(() => dailyDateKey(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timer);
      const now = new Date();
      set(dailyDateKey(now));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(update, Math.min(60000, midnight.getTime() - now.getTime() + 100));
    };
    update();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') update(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, []);
  return today;
}

function Link({ label, onPress, children, id }: { label: string; onPress(): void; children?: ReactNode; id?: string }) {
  const c = useShell().theme.colors;
  return <Pressable accessibilityRole="link" testID={id} accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => ({ justifyContent: 'center', minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
    {children ?? <Text style={{ color: c.accent, fontWeight: '700', fontSize: 15 }}>{label}</Text>}
  </Pressable>;
}

function Heading({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={{ color: useShell().theme.colors.text, fontFamily: 'serif', fontSize: 23 }}>{children}</Text>;
}

function Status({ message, retry }: { message: string; retry?: () => void }) {
  return <View><Text accessibilityLiveRegion="polite" style={{ color: useShell().theme.colors.muted }}>{message}</Text>
    {retry && <Link label="Try again" onPress={retry} />}</View>;
}

function Entry({ part, kind, date, onChoose }: { onChoose?(route: Route): void; part: DailyPart; kind: Kind; date?: string }) {
  const s = useShell();
  const c = s.theme.colors;
  const locked = part.access.state === 'locked';
  const caption = date || names[kind];
  const open = () => {
    if (locked) return s.showOffer(part.access.offerKey ?? null);
    const route = documentRoute(part.document);
    if (route) (onChoose ?? s.navigate)(route);
  };
  return <Link label={caption + ', ' + part.title + (locked ? ', locked' : ', read and listen')} onPress={open}
    id={date ? 'archive-' + kind + '-' + part.document.id : 'native-home-daily-' + kind}>
    <View style={{ padding: date ? 12 : 16, gap: 5, borderRadius: 14, borderColor: c.border, borderWidth: 1, backgroundColor: c.surface }}>
      <Text style={{ color: c.accent, fontSize: 14, fontWeight: '700' }}>{caption}{locked ? '   🔒 Premium' : ''}</Text>
      <Text style={{ color: c.text, fontSize: date ? 17 : 20, fontFamily: 'serif' }}>{part.title}</Text>
      {!date && <Text style={{ color: c.muted, fontSize: 14 }}>{kind === 'learning' ? 'Summa Theologiae' : 'Liturgical reflection'}  ·  Read & listen  ›</Text>}
    </View>
  </Link>;
}

function Formation({ date, today }: { date: string; today: string }) {
  const { content, navigate, rememberOffers, theme: { colors: c } } = useShell();
  const answer = useLoad(() => date > today ? Promise.resolve(null) : content.daily(date, true), [content, date, today]);
  const item = answer.data?.date === date ? answer.data : null;
  useEffect(() => { if (item?.offers) rememberOffers(item.offers); }, [item, rememberOffers]);
  if (date > today) return <Status message="Daily readings for this date are not yet available." />;
  if (!item) return <Status message={answer.loading ? 'Loading the readings…' : 'No readings available for this date.'} retry={answer.error ? answer.reload : undefined} />;
  const verse = item.scripture;
  return <>
    {verse ? <View style={{ gap: 7 }}>
      <Text style={{ fontWeight: '700', color: c.accent }}>{date === today ? 'Today’s Scripture' : 'Scripture'}</Text>
      <Text style={{ fontFamily: 'serif', color: c.text, fontSize: 19 }}>{verse.text}</Text>
      <Text style={{ color: c.muted }}>{verse.reference}  ·  {verse.translation}</Text>
      <Link label="Open in the Catholic Bible" id="open-scripture" onPress={() =>
        navigate({ name: 'read', workId: verse.workId, editionId: verse.editionId, at: verse.path })} />
    </View> : <Status message="No verified Scripture passage is available for this date." />}
    <View testID="native-home-daily" style={{ gap: 10 }}>{kinds.map(kind => item[kind]
      ? <Entry key={kind} part={item[kind]!} kind={kind} />
      : <Status key={kind} message={names[kind] + ' is unavailable for this date.'} />)}</View>
  </>;
}

export function Archives({ today, only, onChoose }: { onChoose?(route: Route): void; today: string; only?: Kind }) {
  const { content, navigate, rememberOffers } = useShell();
  const archive = useLoad(() => content.formationArchive(today), [today, content]);
  const [count, setCount] = useState(25);
  useEffect(() => { if (archive.data) rememberOffers(archive.data.offers); }, [archive.data, rememberOffers]);
  return <>{(only ? [only] : kinds).map(kind => {
    const days = archive.data?.dates.filter(row => row[kind]) ?? [];
    return <View key={kind} style={{ gap: 8 }}>
      <Heading>{archives[kind]}</Heading>
      {!archive.data ? <Status message={archive.loading ? 'Loading…' : 'Couldn’t load previous days.'} retry={archive.error ? archive.reload : undefined} />
        : !days.length ? <Status message="No previous entries are available yet." />
        : days.slice(0, only ? count : 3).map(row => <Entry onChoose={onChoose} key={row.date} kind={kind} date={row.dateLabel} part={row[kind]!} />)}
      {only ? days.length > count && <Link label="Show older days" onPress={() => setCount(count + 25)} />
        : <Link label={'View all ' + (kind === 'learning' ? 'lessons' : 'devotionals')} onPress={() => navigate({ name: 'tab', tab: 'daily', archive: kind })} />}
    </View>;
  })}</>;
}

function Library() {
  const { content, navigate, theme: { colors: c }, consumerArtwork } = useShell();
  const nav = useNavigator();
  const menu = useNavigationMenu();
  const tree = nav?.tree;
  const place = tree && nav?.place ? placeNode(tree, nav.place) : null;
  const resume = place && routeForNode(place);
  const parts = tree?.root.children?.filter(node => node.kind === 'part');
  const courses = useLoad(() => content.courses(), [content]);
  const catalogue = useLoad(() => content.catalogue(), [content]);
  const [expanded, set] = useState(false);
  const bible = catalogue.data?.works.filter(w => w.id.startsWith('bk_dr1899-')) ?? [];
  return <View style={{ gap: 10 }}>
    <Heading>Explore the library</Heading>
    {consumerArtwork && <Image source={{ uri: consumerArtwork }} accessibilityLabel="Saint Thomas Aquinas" style={{ height: 132, borderRadius: 14 }} />}
    {resume && place && <Link label={'Continue reading · ' + place.displayTitle} onPress={() => navigate(resume)} />}
    <Link label="Summa Theologiae"  onPress={() => navigate({ name: 'work', workId: 'bk_summa-theologiae' })} />
    <Text style={{ color: c.muted }}>Read and listen to the complete work, question by question.</Text>
    {parts?.length && menu ? <View testID="home-section-summaParts">
      <Text style={{ color: c.muted }}>{tree?.root.counts?.articles?.toLocaleString('en-US')} articles</Text>
      {parts.map(part => <Link key={part.id} id={'home-part-' + part.id}
        label={part.displayTitle + (part.counts?.questions ? ' · ' + part.counts.questions + ' q.' : '')}
        onPress={() => menu.open({ at: part.id })} />)}
    </View> : null}
    <Link label={expanded ? 'Close Catholic Bible' : 'Catholic Bible'} onPress={() => set(!expanded)} />
    <Text style={{ color: c.muted }}>Explore the Douay-Rheims Bible in the Challoner revision.</Text>
    {expanded && (bible.length ? bible.map(w => <Link key={w.id} label={w.title} onPress={() => navigate({ name: 'work', workId: w.id })} />)
      : <Status message={catalogue.loading ? 'Loading…' : 'Bible books are unavailable.'} retry={catalogue.reload} />)}
    <Heading>Guided courses</Heading>
    {courses.data?.map(course => <Link key={course.id} label={course.title} onPress={() => navigate({ name: 'course', courseId: course.id })}>
      <View style={{ gap: 5, borderTopWidth: 1, borderColor: c.border, paddingVertical: 12 }}>
        <Text style={{ fontFamily: 'serif', fontSize: 19, color: c.text }}>{course.title}  ›</Text>
        {course.summary && <Text style={{ color: c.muted }}>{course.summary}</Text>}
      </View>
    </Link>)}
    {!courses.data?.length && <Status message={courses.loading ? 'Loading courses…' : 'Courses are unavailable.'} retry={courses.reload} />}
  </View>;
}

function Month({ day, today, select }: { day: string; today: string; select(iso: string): void }) {
  const c = useShell().theme.colors;
  const d = civil(day);
  const date = (offset: number, n: number) => new Date(d.getFullYear(), d.getMonth() + offset, n, 12);
  const blanks = date(0, 1).getDay();
  const month = (delta: number) => select(dailyDateKey(date(delta, 1)));
  return <View style={{ gap: 8 }}>
    <Heading>Liturgical calendar</Heading>
    <Text style={{ color: c.muted }}>Roman Rite · United States · Sunday Ascension</Text>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
      <Link label="Previous month" onPress={() => month(-1)}><Text style={{ color: c.accent, padding: 12 }}>◀</Text></Link>
      <Text style={{ color: c.text, fontSize: 18 }}>{d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</Text>
      <Link label="Next month" onPress={() => month(1)}><Text style={{ color: c.accent, padding: 12 }}>▶</Text></Link>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {['Su','Mo','Tu','We','Th','Fr','Sa'].map(n => <Text key={n} style={{ color: c.muted, width: '14.28%', textAlign: 'center' }}>{n}</Text>)}
      {Array.from({ length: blanks + date(1, 0).getDate() }, (_, i) => {
        const iso = dailyDateKey(date(0, i - blanks + 1));
        if (i < blanks) return <View key={i} style={{ width: '14.28%' }} />;
        const info = observance(iso);
        return <Pressable key={iso} accessibilityRole="button" accessibilityState={{ selected: iso === day }}
          accessibilityLabel={[fullDate(iso), iso === today ? 'Today' : '', info?.name, info?.season, info?.color].filter(Boolean).join(', ')}
          onPress={() => select(iso)} style={{ width: '14.28%', minHeight: 47, alignItems: 'center', justifyContent: 'center',
            borderRadius: 12, borderWidth: iso === today ? 2 : 0, borderColor: c.accent, backgroundColor: iso === day ? c.border : undefined }}>
          <Text style={{ color: c.text, fontWeight: iso === day ? 'bold' : 'normal' }}>{i - blanks + 1}</Text>
          {info && <View style={{ backgroundColor: colors[info.color], width: 9, height: 9, borderRadius: 5, borderWidth: 1, borderColor: c.muted }} />}
        </Pressable>;
      })}
    </View>
    <Link label="Jump to today" onPress={() => select(today)} />
  </View>;
}

export function Today({ day, archive }: { day?: string; archive?: Kind }) {
  const today = useLocalDay();
  const { theme: { colors: c }, insets, navigate } = useShell();
  const selected = day ?? today;
  const info = observance(selected);
  const select = (iso: string) => navigate({ name: 'tab', tab: 'daily', day: iso }, { replace: !!day });
  return <ScrollView testID="aquinas-today" style={{ backgroundColor: c.background }}
    contentContainerStyle={{ paddingHorizontal: 20, paddingTop: insets.top + 6, paddingBottom: 42, gap: 18, maxWidth: 700, width: '100%', alignSelf: 'center' }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <NavigationMenuButton />
      {day || archive ? <Link label="Back to Today" onPress={() => navigate({ name: 'tab', tab: 'home' })} />
        : <Link label="Liturgical calendar  ›" onPress={() => select(today)} />}
    </View>
    {day && <Month day={day} today={today} select={select} />}
    {!archive && <>
      <View style={{ gap: 5, borderLeftWidth: 5, paddingLeft: 14, borderColor: info ? colors[info.color] : c.border }}>
        <Text style={{ color: c.muted }}>{fullDate(selected)}</Text>
        <Heading>{info?.name ?? 'Observance unavailable'}</Heading>
        <Text style={{ color: c.accent, fontWeight: '700' }}>{info ? info.season + '  ·  ' + info.color : 'Calendar coverage 2026–2030'}</Text>
      </View>
      <Formation key={today + selected} date={selected} today={today} />
    </>}
    {day ? <>
      <Heading>The Church year</Heading>
      {Object.entries(seasons).map(([name, description]) => {
        const year = civil(day).getFullYear();
        let start = new Date(year, name === 'Christmas' ? 11 : 0, 1, 12);
        while (start.getFullYear() === year && observance(dailyDateKey(start))?.season !== name) start.setDate(start.getDate() + 1);
        const iso = dailyDateKey(start);
        return <View key={name}>
          {start.getFullYear() === year ? <Link label={name} onPress={() => select(iso)} /> : <Heading>{name}</Heading>}
          <Text style={{ color: c.text }}>{description}</Text>
        </View>;
      })}
    </> : <>
      {!archive && <Link label="Explore the Church year  ›" onPress={() => select(today)} />}
      <Archives key={today} today={today} only={archive} />
      {!archive && <Library />}
    </>}
  </ScrollView>;
}
