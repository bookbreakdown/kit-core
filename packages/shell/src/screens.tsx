import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Btn, Card, MagicLinkLanding, ManageAccount, PasswordSetupScreen, Row, SignInFlow, Txt, useAuth } from '@libraryofages/auth';
import { dailyDateKey, type DailyItem, type Work } from '@libraryofages/kit-core';
import { useDownloadsOptional } from '@libraryofages/downloads';
import { usePlayerOptional } from '@libraryofages/player';
import type { HomeSection, ShellTab } from './config';
import type { Catalogue, CatalogueEntry, WorkAnswer } from './content';
import { useShell } from './context';
import { downloadId } from './content';

/** Loading state that never unmounts a shown page on a refetch: `loading` is the first load only; errors are the server's sentence. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload(): void } {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load); loadRef.current = load;
  useEffect(() => {
    let live = true;
    loadRef.current().then(
      (data) => { if (live) setState({ data, error: null, loading: false }); },
      (e: unknown) => { if (live) setState((s) => ({ data: s.data, error: e instanceof Error ? e.message : String(e), loading: false })); },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

export function Page({ children, testID, title }: { children: ReactNode; testID: string; title?: string | null }) {
  const s = useShell();
  return (
    <ScrollView style={{ backgroundColor: s.theme.colors.background }} contentContainerStyle={[styles.page, { paddingTop: s.insets.top + 16 }]} testID={testID}>
      <View style={styles.column}>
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

export function LibrarySection({ limit }: { limit?: number }) {
  const s = useShell();
  const cat = useCatalogue();
  if (cat.loading) return <Txt variant="muted" testID="shell-library-loading">Loading the library…</Txt>;
  if (!cat.data) return <Failure error={cat.error ?? 'The library could not be loaded.'} onRetry={cat.reload} testID="shell-library-error" />;
  const works = limit ? cat.data.works.slice(0, limit) : cat.data.works;
  return (
    <View style={styles.section} testID="shell-section-library">
      <Txt variant="heading">Library</Txt>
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

/** Today (kit feature `daily`): the client asks for its own calendar day; the server picks the item. */
export function DailySection() {
  const s = useShell();
  const date = dailyDateKey(new Date());
  const today = useLoad<DailyItem>(() => s.content.daily(date), [s.content, date]);
  return (
    <Card testID="shell-section-daily">
      <Txt variant="label">Today</Txt>
      {today.data ? (
        <>
          {today.data.dateLabel ? <Txt variant="muted">{today.data.dateLabel}</Txt> : null}
          <Txt variant="heading">{today.data.title}</Txt>
        </>
      ) : today.loading ? <Txt variant="muted">Loading today's reading…</Txt> : <Txt variant="muted" testID="shell-daily-message">{today.error}</Txt>}
    </Card>
  );
}

/** Courses (kit feature `courses`): the vertical's course list from the content API. */
export function CoursesSection() {
  const s = useShell();
  const courses = useLoad<CatalogueEntry[]>(() => s.content.courses(), [s.content]);
  return (
    <View style={styles.section} testID="shell-section-courses">
      <Txt variant="heading">Courses</Txt>
      {courses.data ? courses.data.map((c) => <Row key={c.id} title={c.title} testID={`shell-course-${c.id}`} />)
        : courses.loading ? <Txt variant="muted">Loading courses…</Txt> : <Txt variant="muted" testID="shell-courses-message">{courses.error}</Txt>}
    </View>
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
  if (tab === 'library') return <Page testID="shell-screen-library" title="Library"><LibrarySection /></Page>;
  if (tab === 'listen') return <Page testID="shell-screen-listen" title="Listen"><ListenHero /><LibrarySection /></Page>;
  if (tab === 'daily') return <Page testID="shell-screen-daily" title="Today"><DailySection /></Page>;
  return <Page testID="shell-screen-courses" title="Courses"><CoursesSection /></Page>;
}

/** The title page: the work, its editions (each opens in the reader) and, when the vertical keeps downloads on, a download per edition. */
export function WorkScreen({ workId }: { workId: string }) {
  const s = useShell();
  const answer = useLoad<WorkAnswer>(() => s.content.work(workId), [s.content, workId]);
  useEffect(() => { if (answer.data) s.rememberOffers(answer.data.offers); }, [answer.data, s]);
  if (answer.loading) return <Page testID="shell-screen-work-loading"><Txt variant="muted">Loading…</Txt></Page>;
  if (!answer.data) return <Page testID="shell-screen-work-error"><Failure error={answer.error ?? 'This book could not be loaded.'} onRetry={answer.reload} testID="shell-work-error" /></Page>;
  const work = answer.data.work;
  return (
    <Page testID="shell-screen-work" title={work.title}>
      <Btn label="Back" variant="ghost" onPress={() => { if (!s.back()) s.navigate({ name: 'tab', tab: s.config.shell.tabs[0] }); }} testID="shell-work-back" />
      <Btn label="Read" onPress={() => s.navigate({ name: 'read', workId: work.id, editionId: work.defaultEditionId, at: null })} testID="shell-work-read" />
      <Txt variant="heading">Editions</Txt>
      {work.editions.map((e) => <EditionRow key={e.id} work={work} edition={e} />)}
    </Page>
  );
}

function EditionRow({ work, edition }: { work: Work; edition: Work['editions'][number] }) {
  const s = useShell();
  const downloads = useDownloadsOptional();
  const id = downloadId(work.id, edition.id);
  const item = downloads?.items().find((i) => i.id === id && i.kind === 'text') ?? null;
  const [error, setError] = useState<string | null>(null);
  return (
    <Card testID={`shell-edition-${edition.id}`}>
      <Pressable onPress={() => s.navigate({ name: 'read', workId: work.id, editionId: edition.id, at: null })} accessibilityRole="button" testID={`shell-edition-open-${edition.id}`}>
        <Text style={{ color: s.theme.colors.text, fontFamily: s.theme.fonts.serif, fontSize: 17 }}>{edition.label}</Text>
        {edition.description ? <Txt variant="muted">{edition.description}</Txt> : null}
      </Pressable>
      {s.config.features.downloads && downloads ? (
        item ? <Txt variant="muted" testID={`shell-download-state-${edition.id}`}>{item.state === 'ready' ? 'Downloaded' : `Download: ${item.state}`}</Txt>
          : <Btn label="Download" variant="secondary" testID={`shell-download-${edition.id}`}
            onPress={() => { setError(null); downloads.downloadText(id).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e))); }} />
      ) : null}
      {error ? <Txt variant="error">{error}</Txt> : null}
    </Card>
  );
}

export function AccountScreen() {
  const s = useShell();
  const auth = useAuth();
  const legal = s.config.legal;
  return (
    <Page testID="shell-screen-account" title="Account">
      {auth.status === 'restoring' ? <Txt variant="muted">…</Txt> : auth.status === 'signed-in' ? <ManageAccount /> : <SignInFlow kv={s.kv} />}
      <View style={styles.actions}>
        <Btn label="Privacy" variant="ghost" onPress={() => { void Linking.openURL(legal.privacy); }} testID="shell-legal-privacy" />
        <Btn label="Terms" variant="ghost" onPress={() => { void Linking.openURL(legal.terms); }} testID="shell-legal-terms" />
        <Btn label="Help" variant="ghost" onPress={() => { void Linking.openURL(legal.support); }} testID="shell-legal-support" />
      </View>
    </Page>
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
  page: { flexGrow: 1, padding: 20, alignItems: 'center' },
  column: { width: '100%', maxWidth: 560, gap: 14 },
  section: { gap: 6 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
});
