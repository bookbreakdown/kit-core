import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { ApiError } from '@libraryofages/auth';
import { dailyDateKey } from '@libraryofages/kit-core';
import type { DailyAnswer, DailyArchiveDate } from './content';
import { useShell } from './context';
import { documentRoute, type Route } from './route';
import { useLoad } from './screens';

type DailyArchiveProps = {
  kind: 'devotional' | 'learning';
  currentId?: string;
  onNavigate(route: Route): void;
};

const PAGE_SIZE = 5;

/**
 * Whether the old daily surfaces show (today's Home rows "Daily Devotional" / "Daily Learning", and the old menu's
 * Devotionals and Daily Learning tabs, which read the devotional parts of `/daily` and the Aquinas archive at
 * `/api/aq/archive`). They belong to an app that puts its daily on screen through the shell config (a Today tab or a
 * daily Home section: Aquinas), not to every app whose `features.daily` is on: the Ethiopian Bible's daily reading is a
 * tree item shown only by the navigator Home (continuous-bible-navigation Chunk 10), so before the API release its old
 * Home and menu stay exactly as they were.
 */
export function hasDailyArchive(config: { features: { daily: boolean }; shell: { tabs: readonly string[]; home: readonly string[] } }): boolean {
  return config.features.daily && (config.shell.tabs.includes('daily') || config.shell.home.includes('daily'));
}

export function NativeDailyArchive(props: DailyArchiveProps) {
  const [date, setDate] = useState(() => dailyDateKey(new Date()));
  useEffect(() => {
    const updateDate = () => setDate(dailyDateKey(new Date()));
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') updateDate(); });
    const clock = setInterval(updateDate, 60_000);
    return () => { appState.remove(); clearInterval(clock); };
  }, []);
  return <DailyArchiveDay key={date} {...props} date={date} />;
}

function DailyArchiveDay({ date, ...props }: DailyArchiveProps & { date: string }) {
  const { content } = useShell();
  const today = useLoad(() => content.daily(date), [content, date]);
  const archive = useLoad(() => content.dailyArchive(date), [content, date]);
  const [pageCount, setPageCount] = useState(1);
  const dates = archive.data ?? [];
  const visiblePages = Math.min(pageCount, Math.ceil(dates.length / PAGE_SIZE));
  const todayEntry = today.data?.date === date ? archiveEntry(today.data, props.kind) : null;

  return (
    <View testID={`native-daily-archive-${props.kind}`}>
      {todayEntry ? <ArchiveLink {...props} entry={todayEntry} label="Today" /> :
        <ArchiveMessage
          text={today.loading ? 'Loading today…' : 'Today’s entry is unavailable.'}
          retry={today.error ? today.reload : undefined}
        />}
      {archive.loading ? <ArchiveMessage text="Loading previous days…" /> : null}
      {archive.error ? <ArchiveMessage text="Previous days couldn’t load." retry={archive.reload} /> : null}
      {archive.data?.length === 0 ? <ArchiveMessage text="No previous days are available yet." /> : null}
      {Array.from({ length: visiblePages }, (_, page) => (
        <DailyArchivePage key={page} {...props} page={page} dates={dates} />
      ))}
      {visiblePages * PAGE_SIZE < dates.length ? (
        <ArchiveAction label="Show older days" onPress={() => setPageCount(pageCount + 1)} />
      ) : null}
    </View>
  );
}

function DailyArchivePage({ dates, page, ...props }: DailyArchiveProps & { dates: DailyArchiveDate[]; page: number }) {
  const { content } = useShell();
  const answers = useLoad(() => Promise.all(dates.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(async (row) => {
    try {
      const day = await content.daily(row.date);
      return day.date === row.date && day.key === row.key ? { day, row } : null;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  })), [content, dates, page]);

  if (answers.loading) return <ArchiveMessage text="Loading previous days…" />;
  if (answers.error) return <ArchiveMessage text="These days couldn’t load." retry={answers.reload} />;

  const entries = (answers.data ?? []).flatMap((answer) => {
    if (!answer) return [];
    const entry = archiveEntry(answer.day, props.kind);
    return entry ? [{ ...entry, ...answer.row }] : [];
  });
  if (entries.length === 0 && page === 0) return <ArchiveMessage text="No entries are available on these days." />;

  return <>{entries.map((entry) => <ArchiveLink key={entry.date} {...props} entry={entry} label={entry.dateLabel} />)}</>;
}

function archiveEntry(answer: DailyAnswer, kind: DailyArchiveProps['kind']) {
  const part = answer[kind] ?? (kind === 'devotional' && answer.document?.kind === 'devotional'
    ? { title: answer.title, document: answer.document } : null);
  const route = part ? documentRoute(part.document) : null;
  return part && route ? { title: part.title, route } : null;
}

type ArchiveEntry = NonNullable<ReturnType<typeof archiveEntry>>;

function ArchiveLink({ currentId, entry, label, onNavigate }: Pick<DailyArchiveProps, 'currentId' | 'onNavigate'> & {
  entry: ArchiveEntry;
  label: string;
}) {
  const { theme } = useShell();
  const selected = entry.route.id === currentId;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${label}, ${entry.title}`}
      accessibilityState={{ selected }}
      onPress={() => onNavigate(entry.route)}
      style={({ pressed }) => [styles.row, {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.colors.border,
        backgroundColor: selected || pressed ? theme.colors.selected ?? theme.colors.surface : undefined,
      }]}
      testID={`native-daily-${entry.route.kind}-${entry.route.id}`}
    >
      <Text style={[styles.label, { color: theme.colors.muted, fontFamily: theme.fonts.sans }]}>{label}</Text>
      <Text style={[styles.title, { color: theme.colors.text, fontFamily: theme.fonts.serif }]}>{entry.title}</Text>
    </Pressable>
  );
}

function ArchiveMessage({ text, retry }: { text: string; retry?: () => void }) {
  const { theme } = useShell();
  return (
    <View style={styles.row}>
      <Text accessibilityLiveRegion="polite" style={[styles.label, { color: theme.colors.muted, fontFamily: theme.fonts.sans }]}>{text}</Text>
      {retry ? <ArchiveAction label="Try again" onPress={retry} /> : null}
    </View>
  );
}

function ArchiveAction({ label, onPress }: { label: string; onPress(): void }) {
  const { theme } = useShell();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.action}>
      <Text style={[styles.actionText, { color: theme.colors.accent, fontFamily: theme.fonts.sans }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  label: { fontSize: 12, lineHeight: 17 },
  title: { fontSize: 17, lineHeight: 23 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  actionText: { fontSize: 13, fontWeight: '600' },
});
