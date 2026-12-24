import { useEffect, useState, type ReactNode } from 'react';
import { useLocalDay } from './useLocalDay';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CardLabel, ConsumerCard } from '../ConsumerUI';
import { FeatureCard, NativeMasthead } from '../NativeConsumerHome';
import { parseRoute } from '../route';
import { Hero } from './Hero';
import { useSerif } from './serif';
import { useShell } from '../context';
import { offlineMessage, useLoad } from '../screens';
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
// The device zone has already selected an ISO day. Keep label and grid
// arithmetic on that civil date even when Android changes zones at runtime.
const civilKey = (date: Date) => date.toISOString().slice(0, 10);
const civil = (iso: string) => new Date(iso + 'T12:00:00Z');
const fullDate = (iso: string) => civil(iso).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

function Card({ children, testID, stripe }: { children: ReactNode; testID?: string; stripe?: string }) {
  const bg = useCardColor();
  return <ConsumerCard testID={testID} style={{ backgroundColor: bg, ...(stripe ? { borderLeftWidth: 5, borderLeftColor: stripe } : null) }}>{children}</ConsumerCard>;
}

/** The web home's card colour; dark keeps the theme's surface, as there. */
function useCardColor() {
  const { theme, config } = useShell();
  return theme.name === 'dark' ? theme.colors.surface : config.consumer?.colors.card ?? theme.colors.surface;
}

/** A tappable line inside a card: hairline above, chevron at the end. */
function Row({ label, spoken, detail, onPress, id, first }: { label: string; spoken?: string; detail?: string | null; onPress(): void; id?: string; first?: boolean }) {
  const c = useShell().theme.colors;
  const serif = useSerif();
  return <Link label={spoken ?? label} onPress={onPress} id={id}>
    <View style={[styles.row, { borderColor: c.border }, first && { borderTopWidth: 0 }]}>
      <View style={styles.flex}>
        <Text style={{ color: c.text, fontFamily: serif, fontSize: 18, lineHeight: 24 }}>{label}</Text>
        {detail ? <Text style={{ color: c.muted, fontSize: 14, lineHeight: 20 }}>{detail}</Text> : null}
      </View>
      <Text accessibilityElementsHidden importantForAccessibility="no" style={{ color: c.accent, fontSize: 20 }}>›</Text>
    </View>
  </Link>;
}

function Link({ label, onPress, children, id }: { label: string; onPress(): void; children?: ReactNode; id?: string }) {
  const c = useShell().theme.colors;
  return <Pressable accessibilityRole="link" testID={id} accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => ({ justifyContent: 'center', minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
    {children ?? <Text style={{ color: c.accent, fontWeight: '700', fontSize: 15 }}>{label}</Text>}
  </Pressable>;
}

function Heading({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={{ color: useShell().theme.colors.text, fontFamily: useSerif(), fontSize: 27, lineHeight: 32 }}>{children}</Text>;
}

function Status({ message, retry }: { message: string; retry?: () => void }) {
  return <View><Text accessibilityLiveRegion="polite" style={{ color: useShell().theme.colors.muted }}>{message}</Text>
    {retry && <Link label="Try again" onPress={retry} />}</View>;
}

function Entry({ part, kind, date, onChoose, row }: { onChoose?(route: Route): void; part: DailyPart; kind: Kind; date?: string; row?: boolean }) {
  const s = useShell();
  const c = s.theme.colors;
  const serif = useSerif();
  const bg = useCardColor();
  const locked = part.access.state === 'locked';
  const caption = date || names[kind];
  const open = () => {
    if (locked) return s.showOffer(part.access.offerKey ?? null);
    const route = documentRoute(part.document);
    if (route) (onChoose ?? s.navigate)(route);
  };
  const spoken = caption + ', ' + part.title + (locked ? ', locked' : ', read and listen');
  const id = date ? 'archive-' + kind + '-' + part.document.id : 'native-home-daily-' + kind;
  if (row) return <Row label={part.title} spoken={spoken} detail={caption + (locked ? '   🔒 Premium' : '')} onPress={open} id={id} />;
  return <Link label={spoken} onPress={open} id={id}>
    <View style={[styles.card, { borderColor: c.border, backgroundColor: bg }]}>
      <CardLabel>{caption}{locked ? '   🔒 Premium' : ''}</CardLabel>
      <Text style={[{ color: c.text, fontSize: 17, lineHeight: 23, fontFamily: serif }, !date && [styles.linkedTitle, { color: c.accent }]]}>{part.title}</Text>
      {!date && <Text style={{ color: c.muted, fontSize: 14 }}>{kind === 'learning' ? 'Summa Theologiae' : 'Liturgical reflection'}  ·  Read & listen  ›</Text>}
    </View>
  </Link>;
}

function Formation({ date, today }: { date: string; today: string }) {
  const { content, navigate, rememberOffers, theme: { colors: c } } = useShell();
  const serif = useSerif();
  const answer = useLoad(() => date > today ? Promise.resolve(null) : content.daily(date, true), [content, date, today]);
  const item = answer.data?.date === date ? answer.data : null;
  useEffect(() => { if (item?.offers) rememberOffers(item.offers); }, [item, rememberOffers]);
  if (date > today) return <Card><Status message="Daily readings for this date are not yet available." /></Card>;
  if (!item) return <Card><Status message={answer.loading ? 'Loading the readings…' : answer.error === offlineMessage ? offlineMessage : 'No readings available for this date.'} retry={answer.error ? answer.reload : undefined} /></Card>;
  const verse = item.scripture;
  const missing = [...(verse ? [] : ['Scripture']), ...kinds.filter(kind => !item[kind]).map(kind => names[kind])];
  return <>
    {verse ? <Card>
      <CardLabel>{date === today ? 'Today’s Scripture' : 'Scripture'}</CardLabel>
      <Text style={{ fontFamily: serif, color: c.text, fontSize: 20, lineHeight: 29 }}>{verse.text}</Text>
      <Text style={{ color: c.muted }}>{verse.reference}  ·  {verse.translation}</Text>
      <Link label="Open in the Catholic Bible" id="open-scripture" onPress={() =>
        navigate({ name: 'read', workId: verse.workId, editionId: verse.editionId, at: verse.path })} />
    </Card> : null}
    <View testID="native-home-daily" style={{ gap: 12 }}>
      {kinds.map(kind => item[kind] ? <Entry key={kind} part={item[kind]!} kind={kind} /> : null)}
      {missing.length ? <Card><Status message={(missing.length > 1
        ? missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1] + ' are'
        : missing[0] + ' is') + ' unavailable for this date.'} /></Card> : null}
    </View>
  </>;
}

export function Archives({ today, only, onChoose }: { onChoose?(route: Route): void; today: string; only?: Kind }) {
  const { content, navigate, rememberOffers } = useShell();
  const archive = useLoad(() => content.formationArchive(today), [today, content]);
  const [count, setCount] = useState(25);
  useEffect(() => { if (archive.data) rememberOffers(archive.data.offers); }, [archive.data, rememberOffers]);
  const all = (kind: Kind) => <Link key={kind} label={'View all ' + (kind === 'learning' ? 'lessons' : 'devotionals')}
    onPress={() => navigate({ name: 'tab', tab: 'daily', archive: kind })} />;
  const status = !archive.data ? <Status message={archive.loading ? 'Loading…' : 'Couldn’t load previous days.'} retry={archive.error ? archive.reload : undefined} /> : null;
  // Both lists come from one request: one notice and one retry.
  if (status && !only) return <Card>
    <Heading>Previous days</Heading>
    {status}
    <View style={styles.pair}>{kinds.map(all)}</View>
  </Card>;
  return <>{(only ? [only] : kinds).map(kind => {
    const days = archive.data?.dates.filter(row => row[kind]) ?? [];
    const body = <>
      <Heading>{archives[kind]}</Heading>
      {status ?? (!days.length ? <Status message="No previous entries are available yet." />
        : days.slice(0, only ? count : 3).map(row => <Entry row={!only} onChoose={onChoose} key={row.date} kind={kind} date={row.dateLabel} part={row[kind]!} />))}
      {only ? days.length > count && <Link label="Show older days" onPress={() => setCount(count + 25)} />
        : all(kind)}
    </>;
    return only ? <View key={kind} style={{ gap: 8 }}>{body}</View> : <Card key={kind}>{body}</Card>;
  })}</>;
}

function Library() {
  const { content, navigate, config, theme: { colors: c } } = useShell();
  const panel = config.consumer?.panels.find(p => p.kind === 'courses');
  const start = config.consumer?.nativeHome?.primary;
  const startRoute = start && parseRoute(start.href, ['home', ...config.shell.tabs]);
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
  return <>
    <Heading>Explore the library</Heading>
    <Card>
      {resume && place && <Row first label={'Continue reading · ' + place.displayTitle} onPress={() => navigate(resume)} />}
      <Row first={!(resume && place)} label="Summa Theologiae" detail="Read and listen to the complete work, question by question."
        onPress={() => navigate({ name: 'work', workId: 'bk_summa-theologiae' })} />
      {parts?.length && menu ? <View testID="home-section-summaParts">
        <Text style={[styles.count, { color: c.muted }]}>{tree?.root.counts?.articles?.toLocaleString('en-US')} articles</Text>
        {parts.map(part => <Row key={part.id} id={'home-part-' + part.id} label={part.displayTitle}
          detail={part.counts?.questions ? part.counts.questions + (part.counts.questions === 1 ? ' question' : ' questions') : null}
          onPress={() => menu.open({ at: part.id })} />)}
      </View> : null}
    </Card>
    <Card>
      <CardLabel>Scripture</CardLabel>
      <Row label={expanded ? 'Close Catholic Bible' : 'Catholic Bible'} detail="Explore the Douay-Rheims Bible in the Challoner revision."
        onPress={() => set(!expanded)} />
      {expanded && (bible.length ? bible.map(w => <Link key={w.id} label={w.title} onPress={() => navigate({ name: 'work', workId: w.id })} />)
        : <Status message={catalogue.loading ? 'Loading…' : 'Bible books are unavailable.'} retry={catalogue.reload} />)}
    </Card>
    <Card>
      <CardLabel>Guided courses</CardLabel>
      {panel?.kind === 'courses' ? <Heading>{panel.title}</Heading> : null}
      {start && startRoute ? <Link label={start.label + '  →'} id="today-free-course" onPress={() => navigate(startRoute)} /> : null}
      {courses.data?.map(course => <Row key={course.id} label={course.title} detail={course.summary}
        onPress={() => navigate({ name: 'course', courseId: course.id })} />)}
      {!courses.data?.length && <Status message={courses.loading ? 'Loading courses…' : 'Courses are unavailable.'} retry={courses.reload} />}
    </Card>
  </>;
}

function Month({ day, today, select }: { day: string; today: string; select(iso: string): void }) {
  const c = useShell().theme.colors;
  const d = civil(day);
  const date = (offset: number, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, n, 12));
  const blanks = date(0, 1).getUTCDay();
  const month = (delta: number) => select(civilKey(date(delta, 1)));
  return <View style={{ gap: 8 }}>
    <Heading>Liturgical calendar</Heading>
    <Text style={{ color: c.muted }}>Roman Rite · United States · Sunday Ascension</Text>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
      <Link label="Previous month" onPress={() => month(-1)}><Text style={{ color: c.accent, padding: 12 }}>◀</Text></Link>
      <Text style={{ color: c.text, fontSize: 18 }}>{d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })}</Text>
      <Link label="Next month" onPress={() => month(1)}><Text style={{ color: c.accent, padding: 12 }}>▶</Text></Link>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {['Su','Mo','Tu','We','Th','Fr','Sa'].map(n => <Text key={n} style={{ color: c.muted, width: '14.28%', textAlign: 'center' }}>{n}</Text>)}
      {Array.from({ length: blanks + date(1, 0).getUTCDate() }, (_, i) => {
        const iso = civilKey(date(0, i - blanks + 1));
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
  const { theme, config, insets, navigate } = useShell();
  const c = theme.colors;
  const serif = useSerif();
  const consumer = config.consumer!;
  const home = consumer.nativeHome;
  const main = !day && !archive;
  const go = (href: string) => {
    const route = parseRoute(href, ['home', ...config.shell.tabs]);
    if (route) navigate(route);
  };
  const selected = day ?? today;
  const info = observance(selected);
  const select = (iso: string) => navigate({ name: 'tab', tab: 'daily', day: iso }, { replace: !!day });
  // The strip under the clock and notch is outside the scroller: the page never shows behind it.
  return <View testID="aquinas-today-safe" style={{ flex: 1, paddingTop: insets.top, backgroundColor: main ? c.surface : c.background }}>
    <ScrollView testID="aquinas-today" style={{ backgroundColor: c.background }}
    contentContainerStyle={{ paddingBottom: 42, maxWidth: 700, width: '100%', alignSelf: 'center' }}>
    {main && home ? <NativeMasthead title={consumer.name} label={home.brandLabel} search={home.secondary} navigate={go} font={serif} titleStyle={styles.brand} />
      : <View style={styles.bar}>
        <NavigationMenuButton />
        <Link label="Back to Today" onPress={() => navigate({ name: 'tab', tab: 'home' })} />
      </View>}
    <View style={styles.page}>
    {day && <Month day={day} today={today} select={select} />}
    {main && <Hero />}
    {!archive && <>
      <Card stripe={info ? colors[info.color] : c.border}>
        <Text style={{ color: c.muted }}>{fullDate(selected)}</Text>
        <Heading>{info?.name ?? 'Observance unavailable'}</Heading>
        <Text style={{ color: c.accent, fontWeight: '700' }}>{info ? info.season + '  ·  ' + info.color : 'Calendar coverage 2026–2030'}</Text>
        {main && <Link label="Liturgical calendar  ›" onPress={() => select(today)} />}
      </Card>
      <Formation key={today + selected} date={selected} today={today} />
    </>}
    {day ? <>
      <Heading>The Church year</Heading>
      {Object.entries(seasons).map(([name, description]) => {
        const year = civil(day).getUTCFullYear();
        const start = new Date(Date.UTC(year, name === 'Christmas' ? 11 : 0, 1, 12));
        while (start.getUTCFullYear() === year && observance(civilKey(start))?.season !== name) start.setUTCDate(start.getUTCDate() + 1);
        const iso = civilKey(start);
        return <View key={name}>
          {start.getUTCFullYear() === year ? <Link label={name} onPress={() => select(iso)} /> : <Heading>{name}</Heading>}
          <Text style={{ color: c.text }}>{description}</Text>
        </View>;
      })}
    </> : <>
      {!archive && <Link label="Explore the Church year  ›" onPress={() => select(today)} />}
      {main && home ? <View style={{ gap: 12 }}>
        <Heading>{home.sectionTitle}</Heading>
        <View style={styles.cards}>{home.cards.map(card =>
          <FeatureCard key={card.href} card={card} colors={consumer.colors} theme={theme} font={serif} navigate={go} />)}</View>
      </View> : null}
      <Archives key={today} today={today} only={archive} />
      {!archive && <Library />}
    </>}
    </View>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { padding: 18, borderRadius: 14, borderWidth: 1, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  count: { paddingBottom: 6 },
  linkedTitle: { fontSize: 27, lineHeight: 32, textDecorationLine: 'underline' },
  pair: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', paddingHorizontal: 18, paddingTop: 6 },
  page: { paddingHorizontal: 18, paddingTop: 14, gap: 14 },
  brand: { fontSize: 20, fontWeight: '400', letterSpacing: -0.4 },
});
