import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocalDay } from './useLocalDay';
import { ApiError, authErrorMessage } from '@libraryofages/auth';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type PressableProps } from 'react-native';
import { CardLabel, ConsumerCard, linkKeyboard, useConsumerLink } from '../ConsumerUI';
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
import { documentRoute, routePath, type Route } from '../route';
import type { DailyAnswer, DailyPart } from '../content';
import { useReadingActions } from './useReadingActions';
import { observance } from './calendar';

type Kind = 'learning' | 'devotional';
const kinds: Kind[] = ['learning', 'devotional'];
const names = { learning: 'Daily Learning', devotional: 'Daily Devotional' };
const archives = { learning: 'Previous lessons', devotional: 'Previous devotionals' };
export const liturgicalColors: Record<string, string> = {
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
const shortDate = (iso: string) => civil(iso).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
const fallbackCopy = { learning: 'Learning', devotional: 'Devotional', listen: 'Listen', read: 'Read', week: 'This week', month: 'Full month', today: 'Today' };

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

function Control({ style, ...props }: PressableProps & { 'aria-controls'?: string; 'aria-pressed'?: boolean }) {
  const { hostPlatform, theme: { colors: c } } = useShell();
  const [focused, setFocused] = useState(false);
  return <Pressable {...props} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={state => [typeof style === 'function' ? style(state) : style,
      hostPlatform === 'web' && focused && { outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2, outlineColor: c.accent }]} />;
}

function Link({ label, onPress, children, id }: { label: string; onPress(): void; children?: ReactNode; id?: string }) {
  const c = useShell().theme.colors;
  return <Control accessibilityRole="link" {...linkKeyboard} testID={id} accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => ({ justifyContent: 'center', minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
    {children ?? <Text style={{ color: c.accent, fontWeight: '700', fontSize: 15 }}>{label}</Text>}
  </Control>;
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
  const { read } = useReadingActions(part);
  const locked = part.access.state === 'locked';
  const caption = date || names[kind];
  const open = () => {
    if (!onChoose || locked || s.sharedBrowserReader) return read();
    const route = documentRoute(part.document);
    if (route) onChoose(route);
  };
  const spoken = caption + ', ' + part.title + (locked ? ', locked' : ', read and listen');
  const id = date ? 'archive-' + kind + '-' + part.document.id : 'native-home-daily-' + kind;
  if (row) return <Row label={part.title} spoken={spoken} detail={caption + (locked ? ' · Premium' : '')} onPress={open} id={id} />;
  return <Link label={spoken} onPress={open} id={id}>
    <View style={[styles.card, { borderColor: c.border, backgroundColor: bg }]}>
      <CardLabel>{caption}{locked ? ' · Premium' : ''}</CardLabel>
      <Text style={[{ color: c.text, fontSize: 17, lineHeight: 23, fontFamily: serif }, !date && [styles.linkedTitle, { color: c.accent }]]}>{part.title}</Text>
      {!date && <Text style={{ color: c.muted, fontSize: 14 }}>{kind === 'learning' ? 'Summa Theologiae' : 'Liturgical reflection'}  ·  Read & listen  ›</Text>}
    </View>
  </Link>;
}

function useFormation(date: string, today: string) {
  const { content, rememberOffers } = useShell();
  const result = useLoad(async () => {
    try {
      const item = date > today ? null : await content.daily(date, true);
      return { date, today, content, item, error: null };
    } catch (e) {
      const error = e instanceof ApiError && e.status === 404 ? 'No readings available for this date.'
        : authErrorMessage(e, { offline: offlineMessage });
      return { date, today, content, item: null, error };
    }
  }, [content, date, today]);
  const response = result.data?.date === date && result.data.today === today && result.data.content === content ? result.data : null;
  const item = response?.item?.date === date ? response.item : null;
  useEffect(() => { if (item?.offers) rememberOffers(item.offers); }, [item, rememberOffers]);
  return { item, loading: !response, error: response?.error, reload: result.reload };
}

function Scripture({ verse, current }: { verse: NonNullable<DailyAnswer['scripture']>; current: boolean }) {
  const { navigate, sharedBrowserReader, theme: { colors: c } } = useShell();
  const open = useConsumerLink();
  const serif = useSerif();
  const route: Route = { name: 'read', workId: verse.workId, editionId: verse.editionId, at: verse.path };
  return <Card>
    <CardLabel>{current ? 'Today’s Scripture' : 'Scripture'}</CardLabel>
    <Text style={{ fontFamily: serif, color: c.text, fontSize: 20, lineHeight: 29 }}>{verse.text}</Text>
    <Text style={{ color: c.muted }}>{verse.reference}  ·  {verse.translation}</Text>
    <Link label="Open in the Catholic Bible" id="open-scripture" onPress={() => sharedBrowserReader ? open(routePath(route)) : navigate(route)} />
  </Card>;
}

function NoFormation({ answer, future }: { answer: ReturnType<typeof useFormation>; future: boolean }) {
  const message = future ? 'Daily readings for this date are not yet available.'
    : answer.loading ? 'Loading the readings…'
      : answer.error ?? 'No readings available for this date.';
  return <Status message={message} retry={answer.error ? answer.reload : undefined} />;
}

function HomeFormation({ date, today }: { date: string; today: string }) {
  const answer = useFormation(date, today);
  const { item } = answer;
  if (!item) return <Card><NoFormation answer={answer} future={date > today} /></Card>;
  const verse = item.scripture;
  const missing = [...(verse ? [] : ['Scripture']), ...kinds.filter(kind => !item[kind]).map(kind => names[kind])];
  return <>
    {verse && <Scripture verse={verse} current={date === today} />}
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

function CalendarDay({ iso, day, today, select, testID }: {
  iso: string; day: string; today: string; select(iso: string): void; testID: string;
}) {
  const { theme: { colors: c } } = useShell();
  const info = observance(iso);
  return <Control testID={testID} accessibilityRole="button" aria-pressed={iso === day} accessibilityState={{ selected: iso === day }}
    accessibilityLabel={[fullDate(iso), iso === today ? 'Today' : '', info?.name, info?.season, info?.color].filter(Boolean).join(', ')}
    onPress={() => select(iso)} style={{
      width: '14.28%', minHeight: 46, alignItems: 'center', justifyContent: 'center', gap: 5,
      borderRadius: 10, borderWidth: iso === today && iso !== day ? 1 : 0, borderColor: c.accent,
      backgroundColor: iso === day ? c.border : undefined,
    }}>
    <Text style={{ color: c.text, fontWeight: iso === day ? '700' : '400', fontSize: 16 }}>{civil(iso).getUTCDate()}</Text>
    {info && <View style={{ backgroundColor: liturgicalColors[info.color], width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: c.muted }} />}
  </Control>;
}

function CalendarGrid({ dates, day, today, select, name }: {
  dates: (string | null)[]; day: string; today: string; select(iso: string): void; name: 'month' | 'week';
}) {
  const c = useShell().theme.colors;
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap' }} testID={'today-' + name}>
    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(n =>
      <Text key={n} accessibilityElementsHidden importantForAccessibility="no"
        style={{ color: c.muted, width: '14.28%', textAlign: 'center', fontSize: 13, lineHeight: 20 }}>{n[0]}</Text>)}
    {dates.map((iso, i) => iso
      ? <CalendarDay key={iso} iso={iso} day={day} today={today} select={select} testID={`today-${name}-${iso}`} />
      : <View key={i} style={{ width: '14.28%' }} />)}
  </View>;
}

function Month({ day, today, select }: { day: string; today: string; select(iso: string): void }) {
  const c = useShell().theme.colors;
  const [viewed, setViewed] = useState(day);
  const d = civil(viewed);
  const date = (offset: number, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, n, 12));
  const blanks = date(0, 1).getUTCDay();
  const dates = Array.from({ length: blanks + date(1, 0).getUTCDate() }, (_, i) => i < blanks ? null : civilKey(date(0, i - blanks + 1)));
  return <View style={{ gap: 8 }} nativeID="today-month-panel">
    <Heading>Liturgical calendar</Heading>
    <Text style={{ color: c.muted }}>Roman Rite · United States · Sunday Ascension</Text>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
      <Link label="Previous month" onPress={() => setViewed(civilKey(date(-1, 1)))}><Text style={{ color: c.accent, padding: 12 }}>◀</Text></Link>
      <Text accessibilityLiveRegion="polite" style={{ color: c.text, fontSize: 18 }}>
        {d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })}
      </Text>
      <Link label="Next month" onPress={() => setViewed(civilKey(date(1, 1)))}><Text style={{ color: c.accent, padding: 12 }}>▶</Text></Link>
    </View>
    <CalendarGrid name="month" dates={dates} day={day} today={today} select={select} />
  </View>;
}

function ObservanceHeading({ day, nativeHome }: { day: string; nativeHome?: boolean }) {
  const c = useShell().theme.colors;
  const serif = useSerif();
  const info = observance(day);
  const color = info?.color;
  return <View style={nativeHome ? { gap: 6 } : styles.observance}>
    {!nativeHome && <View style={[styles.stripe, { backgroundColor: color ? liturgicalColors[color] : c.border, borderColor: c.muted }]} />}
    <View style={[styles.flex, { gap: 3 }]}>
      <Text style={{ color: c.muted, fontSize: 15 }}>{nativeHome ? fullDate(day) : shortDate(day)}</Text>
      <Text accessibilityRole="header" style={{ color: c.text, fontFamily: serif, fontSize: nativeHome ? 27 : 22, lineHeight: nativeHome ? 32 : 26 }}>
        {info?.name ?? 'Observance unavailable'}
      </Text>
      <Text style={{ color: c.accent, fontSize: 14, fontWeight: '700' }}>
        {info && color ? info.season + ' · ' + color[0].toUpperCase() + color.slice(1) : 'Calendar coverage 2026–2030'}
      </Text>
    </View>
  </View>;
}

function ReadingTabs({ kind, choose }: { kind: Kind; choose(kind: Kind): void }) {
  const { config, hostPlatform, theme: { colors: c } } = useShell();
  const copy = config.consumer?.formation ?? fallbackCopy;
  return <View accessibilityRole="tablist" accessibilityLabel="Daily readings" style={[styles.readingTabs, { borderColor: c.border }]}>
    {kinds.map(tab => {
      const selected = tab === kind;
      const selectSibling = (event: { key: string; preventDefault(): void; currentTarget: HTMLElement }) => {
        const next = event.key === 'Home' ? 'learning' : event.key === 'End' ? 'devotional'
          : ['ArrowLeft', 'ArrowRight'].includes(event.key) ? kinds.find(value => value !== tab) : undefined;
        if (!next) return;
        event.preventDefault();
        event.currentTarget.parentElement?.querySelector<HTMLElement>('#today-tab-' + next)?.focus();
        choose(next);
      };
      return <Control key={tab} testID={'today-tab-' + tab} nativeID={'today-tab-' + tab}
        accessibilityRole="tab" aria-selected={selected} accessibilityState={{ selected }} aria-controls="today-reading-panel"
        {...(hostPlatform === 'web' ? { tabIndex: selected ? 0 : -1, onKeyDown: selectSibling } : {})}
        onPress={() => choose(tab)} style={[styles.readingTab, { borderBottomColor: selected ? c.accent : 'transparent' }]}>
        <Text style={{ color: selected ? c.text : c.muted, fontWeight: '700', fontSize: 16 }}>{copy[tab]}</Text>
      </Control>;
    })}
  </View>;
}

function Reading({ answer, day, today, kind, wide }: {
  answer: ReturnType<typeof useFormation>; day: string; today: string; kind: Kind; wide: boolean;
}) {
  const { config, theme: { colors: c } } = useShell();
  const serif = useSerif();
  const copy = config.consumer?.formation ?? fallbackCopy;
  const part = answer.item?.[kind];
  const actions = useReadingActions(part);
  return <View role="tabpanel" nativeID="today-reading-panel" aria-labelledby={'today-tab-' + kind} style={{ gap: 8, minHeight: 124 }}>
    {part ? <>
      <Text accessibilityRole="header" style={{ color: c.text, fontFamily: serif, fontSize: wide ? 28 : 23, lineHeight: wide ? 34 : 28 }}>
        {part.title}
      </Text>
      <Text style={{ color: c.muted, fontSize: 15 }}>
        {kind === 'learning' ? 'Summa Theologiae' : 'A liturgical reflection'}
      </Text>
      <View style={styles.actions}>
        <Control testID="today-listen" accessibilityRole="button" disabled={actions.busy} accessibilityState={{ busy: actions.busy, disabled: actions.busy }}
          onPress={actions.listen} style={({ pressed }) => [styles.action, !wide && styles.flex, {
            backgroundColor: config.consumer?.colors.gold ?? c.accent, borderColor: config.consumer?.colors.gold ?? c.accent,
            opacity: pressed || actions.busy ? 0.65 : 1,
          }]}>
          <Text style={{ color: config.consumer?.colors.hero ?? c.onAccent, fontSize: 16, fontWeight: '700' }}>{copy.listen}</Text>
        </Control>
        <Control testID="today-read" accessibilityRole="button" disabled={actions.busy} onPress={actions.read}
          style={({ pressed }) => [styles.action, !wide && styles.flex, { borderColor: c.accent, opacity: pressed || actions.busy ? 0.65 : 1 }]}>
          <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>{copy.read}</Text>
        </Control>
      </View>
      {actions.error && <Status message={actions.error} />}
    </> : answer.item
      ? <Status message={names[kind] + ' is unavailable for this date.'} />
      : <NoFormation answer={answer} future={day > today} />}
  </View>;
}

function DailyContent({ day, today, kind, choose, select, wide, initialMonth }: {
  day: string; today: string; kind: Kind; choose(kind: Kind): void; select(iso: string): void; wide: boolean; initialMonth: boolean;
}) {
  const { config, theme: { colors: c }, hostPlatform } = useShell();
  const copy = config.consumer?.formation ?? fallbackCopy;
  const [month, setMonth] = useState(initialMonth);
  const answer = useFormation(day, today);
  const first = civil(day);
  first.setUTCDate(first.getUTCDate() - first.getUTCDay());
  const dates = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(date.getUTCDate() + index);
    return civilKey(date);
  });
  const heading = <ObservanceHeading day={day} />;
  const reading = <View style={[styles.reading, wide && styles.flex]}>
    <ReadingTabs kind={kind} choose={choose} />
    <Reading key={day + kind} answer={answer} day={day} today={today} kind={kind} wide={wide} />
  </View>;
  const calendar = <View style={{ gap: 4 }}>
    <CalendarGrid name="week" dates={dates} day={day} today={today} select={select} />
    <View style={styles.pair}>
      <Control accessibilityRole="button" aria-controls="today-month-panel" aria-expanded={month} accessibilityState={{ expanded: month }}
        testID="today-month-toggle" onPress={() => setMonth(!month)}
        style={({ pressed }) => ({ justifyContent: 'center', minHeight: 44, opacity: pressed ? 0.65 : 1 })}>
        <Text style={{ color: c.accent, fontSize: 16, fontWeight: '700' }}>{month ? copy.week : copy.month + ' →'}</Text>
      </Control>
      {day !== today && <Link label={copy.today} onPress={() => select(today)} id="today-jump" />}
    </View>
  </View>;
  return <>
    <ConsumerCard testID="today-main-card" style={{ backgroundColor: useCardColor(), padding: wide ? 24 : 16, gap: 18 }}>
      {wide ? <View style={styles.columns}>
        <View style={[styles.flex, { gap: 12 }]}>{heading}{calendar}</View>
        {reading}
      </View> : <>{heading}{reading}{calendar}</>}
      {month && <Month key={day} day={day} today={today} select={select} />}
    </ConsumerCard>
    {answer.item?.scripture && <Scripture verse={answer.item.scripture} current={day === today} />}
    {hostPlatform !== 'web' && month && <ChurchYear day={day} select={select} />}
  </>;
}

function ChurchYear({ day, select }: { day: string; select(iso: string): void }) {
  const c = useShell().theme.colors;
  return <Card>
    <Heading>The Church year</Heading>
    {Object.entries(seasons).map(([name, description]) => {
      const year = civil(day).getUTCFullYear();
      const start = new Date(Date.UTC(year, name === 'Christmas' ? 11 : 0, 1, 12));
      while (start.getUTCFullYear() === year && observance(civilKey(start))?.season !== name) start.setUTCDate(start.getUTCDate() + 1);
      return <View key={name}>
        {start.getUTCFullYear() === year ? <Link label={name} onPress={() => select(civilKey(start))} /> : <Heading>{name}</Heading>}
        <Text style={{ color: c.text }}>{description}</Text>
      </View>;
    })}
  </Card>;
}

export function Today({ day, archive, part, home = false }: { day?: string; archive?: Kind; part?: Kind; home?: boolean }) {
  const today = useLocalDay();
  const { theme, config, insets, navigate, hostPlatform } = useShell();
  const c = theme.colors;
  const serif = useSerif();
  const consumer = config.consumer!;
  const native = consumer.nativeHome;
  const web = hostPlatform === 'web';
  const wide = useWindowDimensions().width >= 760;
  const go = (href: string) => {
    const route = parseRoute(href, ['home', ...config.shell.tabs]);
    if (route) navigate(route);
  };
  const scroll = useRef<ScrollView>(null);
  const selected = day ?? today;
  useEffect(() => {
    if (web) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [selected, web]);
  const info = observance(selected);
  const select = (iso: string) => navigate({ name: 'tab', tab: 'daily', day: home || iso !== today ? iso : undefined, part }, { replace: !home && !!day });
  const choose = (kind: Kind) => {
    if (kind !== (part ?? 'learning')) navigate({ name: 'tab', tab: 'daily', day, part: kind });
  };
  return <View testID="aquinas-today-safe" style={{ flex: 1, paddingTop: insets.top, backgroundColor: home ? c.surface : c.background }}>
    <ScrollView ref={scroll} testID="aquinas-today" style={{ backgroundColor: c.background }}
      contentContainerStyle={{ paddingBottom: 42, maxWidth: web ? 1120 : 700, width: '100%', alignSelf: 'center' }}>
      {home && native ? <NativeMasthead title={consumer.name} label={native.brandLabel} search={native.secondary} navigate={go} font={serif} titleStyle={styles.brand} />
        : !web && <View style={styles.bar}>
          <NavigationMenuButton />
          <Link label="Back to Today" onPress={() => navigate({ name: 'tab', tab: 'home' })} />
        </View>}
      <View style={[styles.page, web && { paddingTop: 18 }]}>
        {home ? <>
          <Hero />
          <Card stripe={info ? liturgicalColors[info.color] : c.border}>
            <ObservanceHeading day={selected} nativeHome />
            <Link label="Liturgical calendar  ›" onPress={() => select(today)} />
          </Card>
          <HomeFormation key={today} date={today} today={today} />
          <Link label="Explore the Church year  ›" onPress={() => select(today)} />
          {native && <View style={{ gap: 12 }}>
            <Heading>{native.sectionTitle}</Heading>
            <View style={styles.cards}>{native.cards.map(card =>
              <FeatureCard key={card.href} card={card} colors={consumer.colors} theme={theme} font={serif} navigate={go} />)}</View>
          </View>}
        </> : !archive && <DailyContent day={selected} today={today} kind={part ?? 'learning'} choose={choose} select={select} wide={wide} initialMonth={!web && !!day} />}
        <Archives key={today + (archive ?? '')} today={today} only={archive} />
        {home && <Library />}
      </View>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 36 },
  observance: { flexDirection: 'row', alignItems: 'stretch', gap: 12 },
  stripe: { width: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 3 },
  reading: { gap: 14, minWidth: 0 },
  readingTabs: { flexDirection: 'row', borderBottomWidth: 1 },
  readingTab: { flex: 1, minWidth: 0, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3 },
  action: { minHeight: 48, paddingHorizontal: 16, borderWidth: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: 8 },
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
