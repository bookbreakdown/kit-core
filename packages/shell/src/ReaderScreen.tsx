import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Linking, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { DailyEmail } from './aquinas/DailyEmail';
import { useLibrary } from './library';
import { NarrationInvitation } from './NarrationOffer';
import { Btn, Txt, useAuth } from '@libraryofages/auth';
import type { Annotation, Edition, ReadingPosition, Timing } from '@libraryofages/kit-core';
import { useAnnotationAudio, usePlaybackClock, usePlayerOptional } from '@libraryofages/player';
import { Reader, type EditionCarry, type ReaderAction, type ReaderHandle } from '@libraryofages/reader';
import type { AnnotationsAnswer, AudioAnswer, DocumentAnswer, WorkAnswer } from './content';
import { useShell } from './context';
import { fullOffer, LockedOffer, OfferCard, OfferSheet } from './Offer';
import { parseRoute, type Arrival, type DocumentRoute } from './route';
import { offlineMessage, Page, useLoad } from './screens';
import { useDownloadedText } from './downloadedText';
import { useNativeCanonPlayback } from './NativeCanonPlayback';
import { useNavigationMenu } from './NativeNavigationEntry';
import { courseModuleId, isDateKey, findNode, indexTree, nextPlayable, previousPlayable, type ContentTreeAnswer, type TreeNode } from '@libraryofages/kit-core';
import { useNavigator } from './navigator/NavigatorProvider';
import { useNavigatorSwitches } from './navigator/switches';
import { ExtendedLabel, scopeOf, useContinuousPlayback } from './navigator/ContinuousPlayback';
import { nodeForRoute, routeForNode } from './navigator/routes';
import { listenFromAccess, useListenAction, useListenResume, type ListenInfo, type ListenOutcome, type ListenTarget } from './listen/ListenButton';
import type { DocumentRef } from '@libraryofages/kit-core';
import { useCourseActivity } from './CourseProgress';

/** The content API names a summary's edition `…-summary` (the website keeps its place under the same key). */
const isSummary = (editionId: string) => editionId.endsWith('-summary');

/** Editions, daily readings, and lessons all use the same paged reader and playback controls. */
export function ReaderScreen({ workId, editionId, at, unit, arrival }: { workId: string; editionId: string; at: string | null; unit?: string; arrival?: Arrival }) {
  const s = useShell();
  const { content } = s;
  const canonPlayback = useNativeCanonPlayback();
  // A book's translations share one place. Its summary is another text, with its own addresses, so it keeps its own.
  const contentKey = unit ? `${workId}:${unit}` : isSummary(editionId) ? `${workId}:${editionId}` : workId;
  const work = useLoad<WorkAnswer>(() => content.work(workId), [content, workId]);
  const doc = useLoad<DocumentAnswer>(() => content.document(workId, editionId, unit), [content, workId, editionId, unit]);
  const notes = useLoad<AnnotationsAnswer | null>(
    () => s.config.features.annotations ? content.annotations(workId, editionId, unit) : Promise.resolve(null),
    [content, workId, editionId, unit, s.config.features.annotations],
  );
  const audio = useLoad<AudioAnswer | null>(
    () => content.audio(workId, editionId, unit).catch(() => null), [content, workId, editionId, unit],
  );
  useEffect(() => { if (work.data) s.rememberOffers(work.data.offers); }, [work.data, s.rememberOffers]);
  const loadTiming = useCallback((index: number) => content.timing(workId, editionId, index, unit), [content, workId, editionId, unit]);
  // (A website: up from a book opened by a link, in its place, so the browser's Back still leaves.)
  const goBack = () => { if (!s.back()) s.navigate({ name: 'work', workId }, s.webReader ? { replace: true } : undefined); };
  // No connection: the downloaded text, when this reader has it.
  const downloaded = useDownloadedText();
  const away = !doc.data && !unit && doc.error === offlineMessage;
  const copy = useLoad<DocumentAnswer | null>(
    () => away && downloaded.settled ? downloaded.open(workId, editionId) : Promise.resolve(null),
    [away, downloaded.settled, downloaded.open, workId, editionId],
  );
  const data = doc.data ?? (away ? copy.data : null);
  if (!data) return <ReadingStatus loading={doc.loading} error={doc.error} onRetry={doc.reload} onBack={goBack} />;
  if (!at && !s.accountPlaces) return <ReadingStatus loading error={null} onRetry={doc.reload} onBack={goBack} />;
  return <ReadingSurface bookId={contentKey} data={data} notes={notes.data} audio={audio.data} loadTiming={loadTiming} at={at} arrival={arrival}
    editions={work.data?.work.editions ?? null} editionId={editionId} place={{ workId, editionId, unit, at }}
    canonAudio={canonPlayback && !unit && work.data ? {
      workId,
      manual: editionId !== work.data.work.defaultEditionId,
    } : undefined}
    // A saved place follows by itself; one the reader only opened is saved nowhere, so the route carries it.
    // Between a book and its summary nothing is carried: each opens at its own place.
    onEditionChange={(id, carry) => s.navigate({ name: 'read', workId, editionId: id, unit, ...(carry.unsaved && carry.path && isSummary(id) === isSummary(editionId)
      ? { at: carry.path, arrival: carry.restoredAt === undefined ? { from: 'edition' } : { from: 'restored', at: carry.restoredAt } } : { at: null }) }, { replace: true, still: carry.restoredAt !== undefined })}
    onPlace={(path, still) => s.navigate({ name: 'read', workId, editionId, unit, at: path }, { replace: true, still })} onBack={goBack} />;
}

/** A document reference uses the same authenticated content client without inventing work or edition IDs. */
export function NativeDocumentScreen({ route }: { route: DocumentRoute }) {
  const s = useShell();
  const { kind, id, at, arrival } = route;
  const { content } = s;
  const scoped = useCallback(async <T,>(read: () => Promise<T>) => ({ content, answer: await read() }), [content]);
  const doc = useLoad(() => scoped(() => content.documentRef(kind, id)), [kind, id, scoped]);
  const notes = useLoad(
    () => scoped(() => s.config.features.annotations ? content.annotationsRef(kind, id) : Promise.resolve(null)),
    [kind, id, scoped, s.config.features.annotations],
  );
  const audio = useLoad(() => scoped(() => content.audioRef(kind, id).catch(() => null)), [kind, id, scoped]);
  const loadTiming = useCallback((index: number) => content.timingRef(kind, id, index), [content, kind, id]);
  // From an email or a shared link a website's reading leads back to its own day.
  const day = s.webReader && kind !== 'lesson' && isDateKey(id) ? { day: id, part: kind } : {};
  const goBack = () => { if (!s.back()) s.navigate({ name: 'tab', tab: kind === 'lesson' ? 'courses' : 'daily', ...day }); };
  // When the account or entitlement changes, wait for this viewer's payload before exposing the previous answer.
  if (doc.data?.content !== content) {
    return <ReadingStatus loading={doc.loading || !!doc.data && !doc.error} error={doc.error} onRetry={doc.reload} onBack={goBack} />;
  }
  if ((kind === 'lesson' && s.config.features.courses && !s.courseProgress) || (!at && !s.accountPlaces)) {
    return <ReadingStatus loading error={null} onRetry={doc.reload} onBack={goBack} />;
  }
  return <ReadingSurface bookId={`${kind}:${id}`} data={doc.data.answer}
    notes={notes.data?.content === content ? notes.data.answer : null} audio={audio.data?.content === content ? audio.data.answer : null}
    loadTiming={loadTiming} at={at} arrival={arrival} testID="shell-screen-document" documentRef={{ kind, id }}
    onPlace={(path, still) => s.navigate({ name: 'document', kind, id, at: path }, { replace: true, still })} onBack={goBack} />;
}

function ReadingStatus({ loading, error, onRetry, onBack }: { loading: boolean; error: string | null; onRetry(): void; onBack(): void }) {
  if (loading && !error) return <Page testID="shell-reader-loading"><Txt variant="muted">Opening…</Txt><Btn label="Back" variant="ghost" onPress={onBack} /></Page>;
  return <Page testID="shell-reader-error">
    <Txt variant="error">{error ?? 'This text could not be opened.'}</Txt>
    <Btn label="Try again" variant="secondary" onPress={onRetry} />
    <Btn label="Back" variant="ghost" onPress={onBack} />
  </Page>;
}

function ReadingSurface({ bookId, data, notes, audio, loadTiming, at, arrival, editions, editionId, canonAudio, place, documentRef, onEditionChange, onPlace, onBack, testID = 'shell-screen-reader' }: {
  bookId: string; data: DocumentAnswer; notes: AnnotationsAnswer | null; audio: AudioAnswer | null;
  loadTiming(index: number): Promise<Timing | null>; at: string | null; arrival?: Arrival; editions?: Edition[] | null; editionId?: string;
  canonAudio?: { workId: string; manual: boolean };
  /** An edition route: where this document sits in the content tree (continuous Bible navigation). */
  place?: { workId: string; editionId: string; unit?: string; at: string | null };
  /** A document route (a lesson, the devotional, Daily Learning): what its Listen plays. */
  documentRef?: DocumentRef;
  onEditionChange?(id: string, carry: EditionCarry): void; onPlace(path: string, still: boolean): void; onBack(): void; testID?: string;
}) {
  const s = useShell();
  const f = s.config.features;
  const { rememberOffers } = s;
  const { document, access } = data;
  const auth = useAuth();
  const courseStore = s.courseProgress;
  const moduleId = documentRef?.kind === 'lesson' && courseModuleId(documentRef.id) && access.state === 'free' ? documentRef.id : null;
  const activity = useCourseActivity(moduleId !== null);
  const moduleCompleted = moduleId !== null && activity.get(moduleId)?.completed;
  const [measuredModule, setMeasuredModule] = useState<string | null>(null);
  const [courseError, setCourseError] = useState<string | null>(null);
  useEffect(() => {
    if (!moduleId || !courseStore) return;
    void courseStore.set('course', moduleId, { completed: false }).catch(() => setCourseError('Could not save module progress. Reopen the module to try again.'));
  }, [moduleId, courseStore]);

  const isGuest = auth.status === 'signed-out';
  const lessonPosition = useMemo(() => {
    if (!moduleId || !courseStore) return null;
    const positions = courseStore.positionStore();
    if (!isGuest) return positions;
    return {
      load: async (id: string) => await positions.load(id) ?? await s.positionStore.load(id),
      save: positions.save,
    };
  }, [moduleId, courseStore, s.positionStore, isGuest]);
  useEffect(() => {
    for (const answer of [data, notes, audio]) if (answer) rememberOffers(answer.offers);
  }, [data, notes, audio, rememberOffers]);

  const player = usePlayerOptional();
  const canonPlayback = useNativeCanonPlayback();
  const clock = usePlaybackClock();
  const annotationAudio = useAnnotationAudio();
  const playlist = audio?.playlist ?? null;
  const matchingTrack = clock && playlist && clock.playlistId === playlist.id ? clock.trackIndex : null;
  const ours = matchingTrack !== null;

  const [timing, setTiming] = useState<{ loader: typeof loadTiming; index: number; timing: Timing | null } | null>(null);
  useEffect(() => {
    if (!f.readAlong || matchingTrack === null) return;
    let live = true;
    loadTiming(matchingTrack).then(
      (value) => { if (live) setTiming({ loader: loadTiming, index: matchingTrack, timing: value }); },
      () => { if (live) setTiming({ loader: loadTiming, index: matchingTrack, timing: null }); },
    );
    return () => { live = false; };
  }, [f.readAlong, matchingTrack, loadTiming]);

  const web = !!s.webReader;
  const [controlsShown, setControlsShown] = useState(false);
  /** The page is where the link, or the saved place, wants it. */
  const [atPlace, setAtPlace] = useState(false);
  const readerRef = useRef<ReaderHandle>(null);
  const readerKey = `${bookId}|${editionId ?? ''}`;
  const seenPlace = useRef<{ key: string; at: string | null; arrival?: Arrival } | null>(null);
  const writtenPlace = useRef<{ key: string; at: string } | null>(null);
  const applyRoutePlace = useCallback(() => {
    if (seenPlace.current?.key === readerKey && seenPlace.current.at === at && (!arrival || seenPlace.current.arrival === arrival)) return false;
    seenPlace.current = { key: readerKey, at, arrival };
    const written = writtenPlace.current;
    writtenPlace.current = null;
    // A restored screen is the reader's own opening (initialAnchor), which prefers a newer place of the account.
    if (arrival?.from === 'restored') return false;
    if (!at || (!arrival && written?.key === readerKey && written.at === at)) return false;
    return readerRef.current?.goToAnchor(at, { fromRoute: arrival?.from === 'pick' ? 'pick' : 'link' }) ?? false;
  }, [readerKey, at, arrival]);
  useEffect(() => {
    // The first page report comes after the reader restores its saved place.
    // A new route within that same reader can be applied immediately.
    if (seenPlace.current?.key === readerKey) applyRoutePlace();
  }, [readerKey, applyRoutePlace]);
  const nav = useNavigator();
  const noteReached = web ? nav?.noteReached : undefined;
  const onPosition = useCallback((p: ReadingPosition) => {
    if (moduleId) setMeasuredModule(moduleId);
    if (applyRoutePlace()) return;
    if (web) setAtPlace(true);
    const path = p.anchor?.path ?? null;
    // Safari reports several pages before the address is drawn again: the last one written is what it will be.
    const written = web && writtenPlace.current?.key === readerKey ? writtenPlace.current.at : at;
    if (path && path !== written) {
      writtenPlace.current = { key: readerKey, at: path };
      const still = readerRef.current ? !readerRef.current.hasMoved() : false;
      if (!still) noteReached?.();
      onPlace(path, still);
    }
  }, [readerKey, applyRoutePlace, at, onPlace, moduleId, web, noteReached]);

  // --- continuous Bible navigation (Chunk 9): the reader-player screen over the content tree ---------------------------
  const switches = useNavigatorSwitches();
  const continuous = useContinuousPlayback();
  const tree = nav?.active ? nav.tree : null;
  const nodeId = tree && place ? nodeForRoute(tree, { name: 'read', workId: place.workId, editionId: place.editionId, at: place.at, ...(place.unit ? { unit: place.unit } : {}) }) : null;
  const node = tree && nodeId ? findNode(tree, nodeId) : null;
  const readerPlayer = !!tree && !!node && !!nav?.config.readerPlayer;
  const narration = continuous?.nodeId && tree ? findNode(tree, continuous.nodeId) : null;
  const managed = !!(node && continuous && f.readAlong);
  const sync = nav?.sync;
  const detach = useCallback(() => {
    if (managed && narration && nav?.sync === 'following') nav.setSync('detached');
  }, [managed, narration, nav]);
  const continuousHere = !!node && narration?.id === node.id;
  const home = () => s.navigate({ name: 'tab', tab: 'home' });
  const showHome = !!nav && s.tabs.includes('home');

  const reconnect = () => {
    readerRef.current?.closeAnnotation();
    continuous?.reconnect();
  };
  const playHere = () => {
    readerRef.current?.closeAnnotation();
    if (continuous && node) void continuous.play(node, { fromReader: true, fromPath: at });
  };
  const [listenError, setListenError] = useState(false);
  const listen = useCallback(async () => {
    if (!player || canonAudio && canonPlayback?.loading) return;
    setListenError(false);
    if (continuous && node) {
      if (continuousHere) { player.toggle(); return; }
      if (!await continuous.play(node, { fromPath: at })) setListenError(true);
      return;
    }
    if (ours) { player.toggle(); return; }
    if (canonAudio && canonPlayback) {
      const item = await canonPlayback.start({ workId: canonAudio.workId, editionId }, { manualEdition: canonAudio.manual, follow: true });
      if (!item) setListenError(true);
      return;
    }
    if (!playlist?.tracks.length) return;
    await player.load(playlist);
    player.play();
  }, [player, playlist, ours, canonAudio, canonPlayback, editionId, continuous, continuousHere, node, at]);

  const audioOffer = audio ? Object.keys(audio.offers)[0] : undefined;
  const offerKey = access.offerKey ?? audioOffer ?? null;
  const showOffer = () => s.showOffer(offerKey, 'read');
  const menu = useNavigationMenu();

  // --- Chunk 9c: Listen everywhere. With the navigator block (EC, Aquinas; before `/toc` answers too) the reader always
  // shows Listen in its app bar, whatever the reading mode or the entitlement; a tap follows the shared rules.
  const listenEverywhere = !!nav;
  const listenTarget: ListenTarget | null = node ? { kind: 'node', node, fromPath: at }
    : place ? { kind: 'edition', workId: place.workId, editionId: place.editionId, unit: place.unit ?? null, title: document.title }
    : documentRef ? { kind: 'document', document: documentRef } : null;
  // No tree `listen` here: the state comes from this screen's own answers (the text's access, the recording's tracks).
  const derivedInfo: ListenInfo | undefined = node ? undefined
    : access.state === 'locked' ? listenFromAccess(access)
    : audio && !audio.playlist.tracks.length ? (audioOffer ?? access.offerKey ? { state: 'locked', offerKey: audioOffer ?? access.offerKey } : { state: 'notNarrated' })
    : audio ? { state: 'free' } : undefined;
  const here = continuous && node ? continuousHere && (!managed || sync === 'following') : ours;
  const listenOverride = useCallback(async (): Promise<ListenOutcome | null> => {
    // Today's canon playback (the tree not loaded): the reader's own start, as before.
    if (node || !canonAudio || !canonPlayback || derivedInfo?.state !== 'free') return null;
    const item = await canonPlayback.start({ workId: canonAudio.workId, editionId }, { manualEdition: canonAudio.manual, follow: true });
    return item ? { kind: 'played' } : { kind: 'failed' };
  }, [node, canonAudio, canonPlayback, derivedInfo?.state, editionId]);
  const listenAction = useListenAction({
    // (Every reading route has a place or a document reference; the fallback is never reached.)
    target: listenTarget ?? { kind: 'edition', workId: bookId, editionId: editionId ?? '' },
    info: derivedInfo, playingHere: here, override: listenOverride,
  });
  const listenLabel = listenAction.label ?? 'Listen';
  const startHere = managed && narration && sync !== 'following';
  const [resuming, setResuming] = useState<string | null>(null);
  const pressListen = () => {
    if (resuming === 'listen') setResuming(null);
    if (documentRef && s.config.key === 'aquinas') readerRef.current?.followNarration();
    if (startHere && node?.listen?.state !== 'locked') playHere();
    else void listenAction.press();
  };
  // Aquinas's contents hold the Summa only (its articles load later): its Bible never gets a place there.
  const outside = s.config.key === 'aquinas' && !place?.unit;
  // Back from the website's unlock page: go on with what the person was doing there.
  const listenState = node?.listen?.state ?? derivedInfo?.state;
  const [treeLate, setTreeLate] = useState(false);
  // The browser may refuse sound before a tap on the page: then one button says Play.
  const [resumed, setResumed] = useState(false);
  const [resumedEmail, setResumedEmail] = useState(false);
  // The website's devotional offers the daily email, as its older reader does.
  const emailDelivery = web && documentRef?.kind === 'devotional' ? data.emailDelivery : undefined;
  useEffect(() => { if (clock?.playing) setResumed(false); }, [clock?.playing]);
  useEffect(() => { setResuming(s.webReader?.takeResume() ?? null); }, []);
  useEffect(() => {
    if (resuming !== 'listen') return;
    const timer = setTimeout(() => setTreeLate(true), 5000);
    return () => clearTimeout(timer);
  }, [resuming]);
  useEffect(() => {
    if (!resuming) return;
    if (resuming === 'listen') {
      // The chapter is known once the contents answered; without them the book's recording plays.
      if (clock?.playing) { setResuming(null); return; }
      if (!listenState || (place && !node && !treeLate && !outside)) return;
      setResuming(null);
      if (listenState === 'free') { setResumed(true); pressListen(); }
      return;
    }
    if (resuming === 'email') { setResuming(null); setResumedEmail(true); return; }
    if (resuming.startsWith('note:') && (!notes || !atPlace)) return;
    const note = notes?.annotations.find((n) => resuming === `note:${n.id}`);
    setResuming(null);
    if (note && note.access.state !== 'locked') readerRef.current?.openAnnotation(note.id);
  });
  // A Home row that opened this screen left its line here ("Genesis 6 isn't narrated yet. Playing Genesis · Summary.").
  const listenNotice = useListenResume()?.notice ?? null;

  const library = useLibrary(place?.workId ?? null);

  const topActions: ReaderAction[] = menu ? [{ key: 'menu', label: 'Menu', onPress: menu.open }] : [];
  if (listenEverywhere) {
    topActions.push({ key: 'listen', label: listenLabel, onPress: pressListen, active: here && !!clock?.playing });
    // A text preview still offers the unlock; locked or missing audio is Listen's job (it opens the offer).
    if (offerKey && access.state === 'preview') topActions.push({ key: 'unlock', label: 'Unlock', onPress: showOffer });
  } else if (continuous && node) topActions.push({
    key: 'listen', label: continuousHere && clock?.playing ? 'Pause' : continuous.loading ? 'Opening…' : 'Listen', onPress: () => { void listen(); }, active: continuousHere && !!clock?.playing,
  });
  else if (playlist?.tracks.length || canonAudio && !canonAudio.manual) topActions.push({
    key: 'listen', label: ours && clock?.playing ? 'Pause' : canonAudio && canonPlayback?.loading ? 'Opening…' : 'Listen', onPress: () => { void listen(); }, active: ours && !!clock?.playing,
  });
  if (!listenEverywhere && offerKey && (access.state === 'preview' || !playlist?.tracks.length)) topActions.push({
    key: 'unlock', label: access.state === 'preview' ? 'Unlock' : 'Unlock audio', onPress: showOffer,
  });

  const renderOffer = useCallback((key: string | null, annotation: Annotation) => {
    const sample = annotation.access.state === 'free';
    const block = s.offerFor(key);
    if (!key || !block || s.hostPlatform === 'web' || !['ec-unlock', 'catalogue:aquinas'].includes(key)) {
      return sample ? null : <OfferCard offer={block} reason={`note:${annotation.id}`} />;
    }
    const colors = s.theme.colors;
    return <Pressable accessibilityRole="button" testID="note-edition" onPress={() => s.showOffer(key)}
      style={{ minHeight: 48, justifyContent: 'center', gap: 5 }}>
      {sample ? <Text style={{ color: colors.muted, fontSize: 16, lineHeight: 23 }}>
        {key === 'ec-unlock' ? 'Find more study notes throughout the Bible.' : 'Find more study notes throughout the Summa.'}
      </Text> : null}
      <Text style={{ color: colors.accent, fontSize: 17, fontWeight: '600' }}>{sample ? 'Explore the full edition  ›' : 'Unlock this study note  ›'}</Text>
    </Pressable>;
  }, [s]);
  const openAnnotationLink = useCallback(async (href: string) => {
    if (/^https:\/\//i.test(href)) {
      await Linking.openURL(href);
      return;
    }
    const destination = parseRoute(href, s.config.shell.tabs);
    if (destination?.name === 'read' || destination?.name === 'document') {
      s.navigate(destination);
      return;
    }
    throw new Error('This reader route is unavailable.');
  }, [s]);
  const previewPages = useCallback((index: number) =>
    access.state === 'preview' && offerKey && index === document.chapters.length - 1
      ? [<ReadingUnlock offerKey={offerKey} key={offerKey} />] : [],
  [access.state, offerKey, document.chapters.length]);

  // Reader slots: "Next: Genesis 7" at each chapter end, "Continue to Exodus" at the end of the volume (both switches
  // apply; unnarrated items are still visited by the reader).
  const docLeaves = useMemo(() => (tree && node ? documentLeaves(tree, node) : []), [tree, node]);
  const loadNode = nav?.loadNode;
  const stepAfter = useCallback((leaf: TreeNode | null): TreeNode | null => {
    if (!tree || !leaf || !switches) return null;
    const step = nextPlayable(tree, leaf.id, switches.treeSwitches, switches.state, { audioOnly: false });
    if (!step) return null;
    if ('pending' in step) { void loadNode?.(step.pending.id).catch(() => {}); return null; }
    return step.node;
  }, [tree, switches, loadNode]);
  const openItem = useCallback((target: TreeNode) => {
    const route = routeForNode(target);
    if (!route) return;
    detach();
    // The reader's place is kept as it goes (its position record); the next item opens at its start.
    const sameDoc = route.name === 'read' && route.workId === place?.workId && route.editionId === place?.editionId && (route.unit ?? undefined) === place?.unit;
    if (sameDoc && route.at && readerRef.current?.goToAnchor(route.at)) return;
    s.navigate(route.name === 'read' ? { ...route, arrival: { from: 'pick' } } : route);
  }, [place, s, detach]);
  const renderChapterEnd = useCallback((index: number) => {
    const leaf = docLeaves.find((l) => l.kind === 'chapter' && l.target?.chapterIndex === index) ?? null;
    const target = stepAfter(leaf);
    return target ? <EndButton theme={s.theme} variant="next" label={`Next: ${target.displayTitle}`} onPress={() => openItem(target)} /> : null;
  }, [docLeaves, stepAfter, openItem, s.theme]);
  const renderDocumentEnd = useCallback(() => {
    if (moduleId && courseStore && measuredModule !== moduleId) return null;
    if (moduleId && courseStore) return moduleCompleted ? <Txt variant="muted">Module completed</Txt>
      : <Btn label="Mark module complete" testID="course-complete-module" variant="secondary" onPress={() => {
        setCourseError(null);
        void courseStore.set('course', moduleId, { completed: true }).catch(() => setCourseError('Could not complete this module. Try again.'));
      }} />;
    const target = stepAfter(docLeaves[docLeaves.length - 1] ?? null);
    if (!target || !tree) return null;
    const scope = target.kind === 'summary' ? scopeOf(tree, target.id) : null;
    return <EndButton theme={s.theme} variant="continue" label={`Continue to ${scope ? scope.title : target.displayTitle}`} onPress={() => openItem(target)} />;
  }, [docLeaves, stepAfter, openItem, s.theme, tree, moduleId, courseStore, moduleCompleted, measuredModule]);
  // The mirror of "Continue to": what Previous opens from the first page on a website. A question of the Summa whose
  // articles are not here yet is fetched first.
  const first = docLeaves[0] ?? null;
  const stepBefore = useMemo(() => (web && tree && first && switches
    ? previousPlayable(tree, first.id, switches.treeSwitches, switches.state, { audioOnly: false }) : null), [web, tree, first, switches]);
  const pendingBefore = stepBefore && 'pending' in stepBefore ? stepBefore.pending.id : null;
  useEffect(() => { if (pendingBefore) void loadNode?.(pendingBefore).catch(() => {}); }, [pendingBefore, loadNode]);
  const beforeStart = useMemo(() => (stepBefore && 'node' in stepBefore
    ? { label: `Previous: ${stepBefore.node.displayTitle}`, open: () => openItem(stepBefore.node) } : null), [stepBefore, openItem]);
  const timeLeftLabel = continuous && node ? continuous.timeLeftLabel(node.id) : null;

  const gatedChapter = access.state === 'preview' && node?.kind === 'chapter' &&
    (node.target?.chapterIndex ?? 0) >= document.chapters.length;
  const c = s.theme.colors;
  const listenFailure = continuous && node ? continuous.error : canonPlayback?.error;
  const listenLine = listenEverywhere ? listenAction.error ?? listenAction.note ?? listenNotice ?? (listenError ? listenFailure : null) : null;
  const barShown = listenEverywhere || readerPlayer && !!node;
  const aquinas = s.config.key === 'aquinas' && (web || s.hostPlatform !== 'web');
  const banner = listenEverywhere && (aquinas || (s.config.key === 'ethiopiancanon' && s.route.name === 'read'));
  const shortTitle = node?.kind === 'article' ? node.title : documentRef?.kind === 'devotional' ? 'Devotional'
    : documentRef?.kind === 'learning' ? 'Daily Learning' : documentRef?.kind === 'lesson' ? 'Lesson' : undefined;
  const availability = node?.listen?.state ?? derivedInfo?.state;
  const barTitle = node?.displayTitle ?? document.title;
  const shut = access.state === 'locked' || gatedChapter;
  const appBar = barShown ? <View testID="reader-app-bar" role={web ? 'banner' : undefined}>
        <View style={[readerStyles.appBar, { paddingTop: s.insets.top, backgroundColor: c.background, borderBottomColor: c.border }]}>
        {menu ? <Pressable accessibilityRole="button" accessibilityLabel="Open navigation menu" onPress={() => menu.open()} testID="reader-app-bar-menu" style={readerStyles.barButton}>
          <Text style={{ color: c.text, fontSize: 22 }}>☰</Text>
        </Pressable> : <View style={readerStyles.barButton} />}
        {showHome ? <Pressable accessibilityRole="button" onPress={home} testID="reader-home" style={readerStyles.barButton}>
          <Text style={{ color: c.accent, fontWeight: '700' }}>Home</Text>
        </Pressable> : null}
        <Text numberOfLines={1} accessibilityRole={web ? 'header' : undefined} style={[readerStyles.barTitle, { color: c.text }]} testID="reader-app-bar-title">{barTitle}</Text>
        {continuous?.extendedOn ? <ExtendedLabel theme={s.theme} onOff={continuous.turnOffExtended} testID="reader-extended-label" /> : null}
        {!banner && !shut && !resumed ? <Pressable accessibilityRole="button" accessibilityLabel={listenEverywhere ? listenLabel : continuousHere && clock?.playing ? 'Pause' : 'Listen'}
          accessibilityState={{ busy: listenAction.busy }}
          onPress={() => { void (listenEverywhere ? pressListen() : listen()); }}
          testID="reader-app-bar-listen" style={readerStyles.barButton}>
          <Text style={{ color: c.accent, fontWeight: '700' }}>{listenEverywhere ? listenLabel : continuousHere && clock?.playing ? 'Pause' : 'Listen'}</Text>
        </Pressable> : null}
        {emailDelivery && !shut ? <DailyEmail initial={emailDelivery} open={resumedEmail} /> : null}
        {library && !shut ? <LibraryButton theme={s.theme} {...library} /> : null}
        {/* On a phone a tap in the middle of the page opens these. */}
        {shut ? <View style={readerStyles.barButton} /> : web ? <Pressable accessibilityRole="button" accessibilityLabel="Reading controls" onPress={() => readerRef.current?.toggleChrome()}
          testID="reader-app-bar-controls" style={readerStyles.barButton} {...{ 'aria-expanded': controlsShown } as object}>
          <Text style={{ color: c.text, fontSize: 17, fontWeight: '600' }}>Aa</Text>
        </Pressable> : null}
        </View>
        {!shut && (banner || resumed) && (!clock?.playing || (aquinas && !!documentRef && !here)) ? <NarrationInvitation testID="reader-app-bar-listen" title={barTitle} aquinas={aquinas} shortTitle={aquinas ? shortTitle : undefined}
          resume={!!clock && here} play={resumed} locked={availability === 'locked'} free={availability === 'free' && !!node}
          busy={listenAction.busy || !!continuous?.loading} onPress={pressListen} /> : null}
      </View> : null;
  if (shut) {
    if (documentRef && s.config.key === 'aquinas' && s.hostPlatform !== 'web' && offerKey && data.offers[offerKey]) {
      return <OfferSheet offer={{ key: offerKey, block: data.offers[offerKey] }} onClose={onBack} />;
    }
    const lockedSummary = s.config.key === 'ethiopiancanon' && node?.kind === 'summary';
    if (lockedSummary && s.hostPlatform !== 'web' && offerKey === 'ec-unlock' && data.offers[offerKey]) {
      return <OfferSheet offer={{ key: offerKey, block: data.offers[offerKey] }} summaryTitle={node.displayTitle}
        onClose={() => { if (!s.back()) home(); }} />;
    }
    const offer = offerKey ? data.offers[offerKey] : undefined;
    const title = lockedSummary ? node.displayTitle : document.title;
    // The same header as the reader, over the same offer as the phones: what the unlock holds, its price, a free sample.
    return <View style={{ flex: 1, backgroundColor: c.background }} testID="shell-reader-locked">
      {appBar}
      {offer && fullOffer(s.config.key, offerKey) ? <View style={{ flex: 1 }} role={web ? 'main' : undefined}>
        <OfferPage />
        <LockedOffer block={offer} title={title} summary={lockedSummary} onClose={onBack} />
      </View> : <Page testID="shell-reader-locked-page" menu={false} title={title}>
        {access.label ? <Txt variant="muted">{access.label}</Txt> : null}
        {offerKey ? <ReadingUnlock offerKey={offerKey} /> : <OfferCard offer={null} />}
        <Btn label="Back" variant="ghost" onPress={onBack} />
      </Page>}
    </View>;
  }
  const reader = <Reader
    browser={web}
    onChromeChange={web ? setControlsShown : undefined}
    ref={readerRef}
    key={bookId}
    bookId={bookId}
    initialAnchor={at}
    initialAnchorFrom={arrival}
    document={document}
    title={document.title}
    themes={s.themes}
    settingsStore={s.settingsStore}
    progressSync={!lessonPosition ? s.progressSync : isGuest ? null : courseStore}
    positionStore={lessonPosition ?? (s.progressSync ? undefined : s.positionStore)}
    // A guest's lesson place joins the account at sign-in, so it follows the synced rule: saved once they moved.
    // So does every place on a website, where a book is often opened by a link.
    saveOnOpen={lessonPosition || web ? false : undefined}
    hostComponent={s.hostComponent}
    insets={barShown ? { top: 0, bottom: 0 } : s.insets}
    onBack={onBack}
    onPositionChange={onPosition}
    onUserNavigate={detach}
    {...(web ? { covered: !!menu?.isOpen || !!player?.expanded } : {})}
    topActions={topActions}
    insertPages={previewPages}
    {...(readerPlayer ? { renderChapterEnd, renderDocumentEnd, timeLeftLabel, ...(web ? { beforeStart } : {}) } : moduleId && courseStore ? { renderDocumentEnd } : {})}
    verseNumbers={f.verseNumbers}
    annotations={f.annotations ? notes?.annotations ?? null : null}
    onAnnotationOpen={() => { if (ours && player?.playing) player.pause(); }}
    onAnnotationLink={openAnnotationLink}
    annotationAudio={f.annotations ? annotationAudio : null}
    renderOffer={renderOffer}
    editions={f.editions ? editions : null}
    editionId={editionId}
    onEditionChange={onEditionChange}
    readAlong={f.readAlong ? {
      following: managed ? sync === 'following' : undefined,
      enabled: !managed || sync === 'following',
      timing: timing && timing.loader === loadTiming && timing.index === matchingTrack ? timing.timing : null,
      clock: ours ? clock : null,
    } : null}
  />;
  return (
    <View style={{ flex: 1 }} testID={testID}>
      {appBar}
      {listenEverywhere ? (listenLine ? <View accessibilityLiveRegion="polite" style={{ paddingTop: 8, paddingHorizontal: 12 }} testID="reader-listen-message">
        <Txt variant={listenAction.error || !(listenAction.note ?? listenNotice) ? 'error' : 'body'}>{listenLine}</Txt>
      </View> : null) : listenError && listenFailure ? <View accessibilityLiveRegion="polite" style={{ paddingTop: readerPlayer ? 8 : s.insets.top + 8, paddingHorizontal: 12 }}>
        <Txt variant="error">{listenFailure}</Txt>
      </View> : null}
      {courseError ? <Txt variant="error">{courseError}</Txt> : null}
      {web ? <View style={{ flex: 1 }} role="main">{reader}</View> : reader}
      {managed && !resumed && continuous && node && narration && nav && sync ? <View {...(web ? { role: 'region' as const, 'aria-label': 'Narration' } : {})} style={{ backgroundColor: c.surface, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, paddingHorizontal: 12 }}>
        <View style={readerStyles.syncRow}>
          <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: 14 }}>
            {clock?.playing ? 'Listening to ' : 'Paused at '}{narration.displayTitle}
            {narration.kind === 'chapter' && continuous.narrationPath?.match(/^\d+:\d+$/) ? ':' + continuous.narrationPath.split(':')[1] : ''}
          </Text>
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: sync !== 'off' }} {...(web ? { 'aria-checked': sync !== 'off' } : {})} accessibilityLabel="Read-along"
            testID="reader-sync" style={readerStyles.barButton} onPress={() => sync === 'off' ? reconnect() : nav.setSync('off')}>
            <Text style={{ color: c.accent, fontWeight: '600' }}>{sync === 'off' ? 'Sync off' : sync === 'following' ? 'Following narration' : 'Browsing'}</Text>
          </Pressable>
        </View>
        {sync !== 'following' ? <View style={readerStyles.syncRow}>
          {sync === 'detached' ? <Pressable accessibilityRole="button" testID="reader-reconnect" style={[readerStyles.barButton, { backgroundColor: c.accent, borderRadius: 12, paddingHorizontal: 12 }]} onPress={reconnect}>
            <Text style={{ color: c.background, fontWeight: '700' }}>Back to Narration</Text>
          </Pressable> : null}
          <Pressable accessibilityRole="button" testID="reader-play-here" style={readerStyles.barButton} disabled={continuous.loading}
            onPress={playHere}>
            <Text style={{ color: c.accent, fontWeight: '600' }}>{continuous.loading ? 'Opening…' : 'Play from Here'}</Text>
          </Pressable>
        </View> : null}
        {continuous.error ? <Txt variant="error">{continuous.error}</Txt> : null}
      </View> : null}
    </View>
  );
}

/** Tells the shell that this page is an offer, for as long as it is shown. */
function OfferPage() {
  const { setOfferPage } = useShell();
  useEffect(() => { setOfferPage(true); return () => setOfferPage(false); }, [setOfferPage]);
  return null;
}

function ReadingUnlock({ offerKey }: { offerKey: string }) {
  const s = useShell();
  const offer = s.offerFor(offerKey);
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 8 }}>
      {offer ? <><Txt variant="heading">{offer.title}</Txt><Txt>{offer.body}</Txt></> : null}
      <Btn label={offer?.cta ?? 'Unlock'} onPress={() => s.showOffer(offerKey, 'read')} />
    </View>
  );
}

/** Save this book, as the website's older reader offers: a bookmark, with its words where there is room. */
function LibraryButton({ theme, saved, press }: { theme: import('@libraryofages/kit-core').Theme; saved: boolean; press(): void }) {
  const c = theme.colors;
  const wide = useWindowDimensions().width >= 760;
  const web = Platform.OS === 'web';
  const shape = (width: number, height: number, fill: string, notch: string, children?: ReactNode) => <View style={{ width, height, backgroundColor: fill, justifyContent: 'flex-end' }}>
    {children}
    <View style={{ width: 0, height: 0, borderLeftWidth: width / 2, borderRightWidth: width / 2, borderBottomWidth: width / 2 - 1, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: notch }} />
  </View>;
  // The button stays where the focus is; what happened is said once.
  const [said, setSaid] = useState('');
  const pressed = useRef(false);
  const add = () => { if (!saved) { pressed.current = true; press(); } };
  useEffect(() => {
    if (!saved) { setSaid(''); return; }
    if (!pressed.current) return;
    pressed.current = false;
    if (web) setSaid('Added to your library'); else AccessibilityInfo.announceForAccessibility('Added to your library');
  }, [saved, web]);
  return <><Pressable accessibilityRole="button" accessibilityLabel={saved ? 'In your library' : 'Add to Library'} onPress={add}
    testID="reader-library" style={[readerStyles.barButton, { flexDirection: 'row', gap: 7 }]}>
    <View {...(web ? { 'aria-hidden': true } : {})}>
      {shape(14, 19, c.accent, c.background, saved ? undefined : <View style={{ position: 'absolute', left: 2, top: 2 }}>{shape(10, 14, c.background, c.accent)}</View>)}
    </View>
    {wide ? <Text style={{ color: c.accent, fontWeight: '700' }}>{saved ? 'In your library' : 'Add to Library'}</Text> : null}
  </Pressable>
  {web ? <Text {...{ 'aria-live': 'polite' } as object} style={readerStyles.said}>{said}</Text> : null}</>;
}

/** The leaves read in one document (same work, edition and unit as `node`), in tree order, without menu shortcuts. */
function documentLeaves(tree: ContentTreeAnswer, node: TreeNode): TreeNode[] {
  const t = node.target;
  return indexTree(tree).leaves.filter((l) => !l.refId && l.target?.workId === t?.workId && l.target?.editionId === t?.editionId
    && (l.target?.unit ? l.target.path : null) === (t?.unit ? t.path : null));
}

/** The reader's end-of-chapter ("Next: Genesis 7", small, right) and end-of-volume ("Continue to Exodus", one plain button). */
function EndButton({ theme, label, variant, onPress }: { theme: import('@libraryofages/kit-core').Theme; label: string; variant: 'next' | 'continue'; onPress(): void }) {
  const c = theme.colors;
  const filled = variant === 'continue';
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={`reader-${variant}-button`}
    style={[readerStyles.end, filled ? { alignSelf: 'center', backgroundColor: c.accent } : { alignSelf: 'flex-end', borderColor: c.accent, borderWidth: 1 }]}>
    <Text style={{ color: filled ? c.background : c.accent, fontWeight: '700', fontSize: 15 }}>{`${label} →`}</Text>
  </Pressable>;
}

const readerStyles = StyleSheet.create({
  said: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
  syncRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2, gap: 4 },
  appBar: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, gap: 4 },
  barButton: { minWidth: 48, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  barTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  end: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, justifyContent: 'center' },
});
