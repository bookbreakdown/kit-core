import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Btn, Txt } from '@libraryofages/auth';
import type { Annotation, Edition, ReadingPosition, Timing } from '@libraryofages/kit-core';
import { useAnnotationAudio, usePlaybackClock, usePlayerOptional } from '@libraryofages/player';
import { Reader, type ReaderAction, type ReaderHandle } from '@libraryofages/reader';
import type { AnnotationsAnswer, AudioAnswer, DocumentAnswer, WorkAnswer } from './content';
import { useShell } from './context';
import { OfferCard } from './Offer';
import { parseRoute, type DocumentRoute } from './route';
import { Page, useLoad } from './screens';
import { useNativeCanonPlayback } from './NativeCanonPlayback';
import { useNavigationMenu } from './NativeNavigationEntry';
import { findNode, indexTree, nextPlayable, type ContentTreeAnswer, type TreeNode } from '@libraryofages/kit-core';
import { useNavigator } from './navigator/NavigatorProvider';
import { useNavigatorSwitches } from './navigator/switches';
import { ExtendedLabel, scopeOf, useContinuousPlayback } from './navigator/ContinuousPlayback';
import { nodeForRoute, routeForNode } from './navigator/routes';

/** Editions, daily readings, and lessons all use the same paged reader and playback controls. */
export function ReaderScreen({ workId, editionId, at, unit }: { workId: string; editionId: string; at: string | null; unit?: string }) {
  const s = useShell();
  const { content } = s;
  const canonPlayback = useNativeCanonPlayback();
  const contentKey = unit ? `${workId}:${unit}` : workId;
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
  const goBack = () => { if (!s.back()) s.navigate({ name: 'work', workId }); };
  if (!doc.data) return <ReadingStatus loading={doc.loading} error={doc.error} onRetry={doc.reload} onBack={goBack} />;
  return <ReadingSurface bookId={contentKey} data={doc.data} notes={notes.data} audio={audio.data} loadTiming={loadTiming} at={at}
    editions={work.data?.work.editions ?? null} editionId={editionId} place={{ workId, editionId, unit, at }}
    canonAudio={canonPlayback && !unit && work.data ? {
      workId,
      manual: editionId !== work.data.work.defaultEditionId,
    } : undefined}
    onEditionChange={(id) => s.navigate({ name: 'read', workId, editionId: id, unit, at: null }, { replace: true })}
    onPlace={(path) => s.navigate({ name: 'read', workId, editionId, unit, at: path }, { replace: true })} onBack={goBack} />;
}

/** A document reference uses the same authenticated content client without inventing work or edition IDs. */
export function NativeDocumentScreen({ route }: { route: DocumentRoute }) {
  const s = useShell();
  const { kind, id, at } = route;
  const { content } = s;
  const scoped = useCallback(async <T,>(read: () => Promise<T>) => ({ content, answer: await read() }), [content]);
  const doc = useLoad(() => scoped(() => content.documentRef(kind, id)), [kind, id, scoped]);
  const notes = useLoad(
    () => scoped(() => s.config.features.annotations ? content.annotationsRef(kind, id) : Promise.resolve(null)),
    [kind, id, scoped, s.config.features.annotations],
  );
  const audio = useLoad(() => scoped(() => content.audioRef(kind, id).catch(() => null)), [kind, id, scoped]);
  const loadTiming = useCallback((index: number) => content.timingRef(kind, id, index), [content, kind, id]);
  const goBack = () => { if (!s.back()) s.navigate({ name: 'tab', tab: kind === 'lesson' ? 'courses' : 'daily' }); };
  // When the account or entitlement changes, wait for this viewer's payload before exposing the previous answer.
  if (doc.data?.content !== content) {
    return <ReadingStatus loading={doc.loading || !!doc.data && !doc.error} error={doc.error} onRetry={doc.reload} onBack={goBack} />;
  }
  return <ReadingSurface bookId={`${kind}:${id}`} data={doc.data.answer}
    notes={notes.data?.content === content ? notes.data.answer : null} audio={audio.data?.content === content ? audio.data.answer : null}
    loadTiming={loadTiming} at={at} testID="shell-screen-document"
    onPlace={(path) => s.navigate({ name: 'document', kind, id, at: path }, { replace: true })} onBack={goBack} />;
}

function ReadingStatus({ loading, error, onRetry, onBack }: { loading: boolean; error: string | null; onRetry(): void; onBack(): void }) {
  if (loading && !error) return <Page testID="shell-reader-loading"><Txt variant="muted">Opening…</Txt><Btn label="Back" variant="ghost" onPress={onBack} /></Page>;
  return <Page testID="shell-reader-error">
    <Txt variant="error">{error ?? 'This text could not be opened.'}</Txt>
    <Btn label="Try again" variant="secondary" onPress={onRetry} />
    <Btn label="Back" variant="ghost" onPress={onBack} />
  </Page>;
}

function ReadingSurface({ bookId, data, notes, audio, loadTiming, at, editions, editionId, canonAudio, place, onEditionChange, onPlace, onBack, testID = 'shell-screen-reader' }: {
  bookId: string; data: DocumentAnswer; notes: AnnotationsAnswer | null; audio: AudioAnswer | null;
  loadTiming(index: number): Promise<Timing | null>; at: string | null; editions?: Edition[] | null; editionId?: string;
  canonAudio?: { workId: string; manual: boolean };
  /** An edition route: where this document sits in the content tree (continuous Bible navigation). */
  place?: { workId: string; editionId: string; unit?: string; at: string | null };
  onEditionChange?(id: string): void; onPlace(path: string): void; onBack(): void; testID?: string;
}) {
  const s = useShell();
  const f = s.config.features;
  const { rememberOffers } = s;
  const { document, access } = data;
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

  const readerRef = useRef<ReaderHandle>(null);
  const applied = useRef<string | null>(null);
  const onPosition = useCallback((p: ReadingPosition) => {
    const key = `${bookId}|${editionId ?? ''}`;
    if (applied.current !== key) {
      applied.current = key;
      if (at && readerRef.current?.goToAnchor(at)) return;
    }
    const path = p.anchor?.path ?? null;
    if (path && path !== at) onPlace(path);
  }, [bookId, editionId, at, onPlace]);

  // --- continuous Bible navigation (Chunk 9): the reader-player screen over the content tree ---------------------------
  const nav = useNavigator();
  const switches = useNavigatorSwitches();
  const continuous = useContinuousPlayback();
  const tree = nav?.active ? nav.tree : null;
  const nodeId = tree && place ? nodeForRoute(tree, { name: 'read', workId: place.workId, editionId: place.editionId, at: place.at, ...(place.unit ? { unit: place.unit } : {}) }) : null;
  const node = tree && nodeId ? findNode(tree, nodeId) : null;
  const readerPlayer = !!tree && !!node && !!nav?.config.readerPlayer;
  // One position: reading writes the same current place that listening writes.
  const setCurrentId = nav?.setCurrentId;
  useEffect(() => { if (nodeId && setCurrentId) setCurrentId(nodeId); }, [nodeId, setCurrentId]);
  const continuousHere = !!continuous && !!node && !!continuous.nodeId && tree !== null && sameRecording(tree, continuous.nodeId, node.id);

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
  const showOffer = () => s.showOffer(offerKey);
  const menu = useNavigationMenu();
  const topActions: ReaderAction[] = menu ? [{ key: 'menu', label: 'Menu', onPress: menu.open }] : [];
  if (continuous && node) topActions.push({
    key: 'listen', label: continuousHere && clock?.playing ? 'Pause' : continuous.loading ? 'Opening…' : 'Listen', onPress: () => { void listen(); }, active: continuousHere && !!clock?.playing,
  });
  else if (playlist?.tracks.length || canonAudio && !canonAudio.manual) topActions.push({
    key: 'listen', label: ours && clock?.playing ? 'Pause' : canonAudio && canonPlayback?.loading ? 'Opening…' : 'Listen', onPress: () => { void listen(); }, active: ours && !!clock?.playing,
  });
  if (offerKey && (access.state === 'preview' || !playlist?.tracks.length)) topActions.push({
    key: 'unlock', label: access.state === 'preview' ? 'Unlock' : 'Unlock audio', onPress: showOffer,
  });

  const renderOffer = useCallback((key: string | null, _annotation: Annotation) => <OfferCard offer={s.offerFor(key)} />, [s]);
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
    // The reader's place is kept as it goes (its position record); the next item opens at its start.
    const sameDoc = route.name === 'read' && route.workId === place?.workId && route.editionId === place?.editionId && (route.unit ?? undefined) === place?.unit;
    if (sameDoc && route.at && readerRef.current?.goToAnchor(route.at)) return;
    s.navigate(route);
  }, [place, s]);
  const renderChapterEnd = useCallback((index: number) => {
    const leaf = docLeaves.find((l) => l.kind === 'chapter' && l.target?.chapterIndex === index) ?? null;
    const target = stepAfter(leaf);
    return target ? <EndButton theme={s.theme} variant="next" label={`Next: ${target.displayTitle}`} onPress={() => openItem(target)} /> : null;
  }, [docLeaves, stepAfter, openItem, s.theme]);
  const renderDocumentEnd = useCallback(() => {
    const target = stepAfter(docLeaves[docLeaves.length - 1] ?? null);
    if (!target || !tree) return null;
    const scope = target.kind === 'summary' ? scopeOf(tree, target.id) : null;
    return <EndButton theme={s.theme} variant="continue" label={`Continue to ${scope ? scope.title : target.displayTitle}`} onPress={() => openItem(target)} />;
  }, [docLeaves, stepAfter, openItem, s.theme, tree]);
  const timeLeftLabel = continuous && node ? continuous.timeLeftLabel(node.id) : null;

  if (access.state === 'locked') {
    return <Page testID="shell-reader-locked" title={document.title}>
      {access.label ? <Txt variant="muted">{access.label}</Txt> : null}
      {offerKey ? <ReadingUnlock offerKey={offerKey} /> : <OfferCard offer={null} />}
      <Btn label="Back" variant="ghost" onPress={onBack} />
    </Page>;
  }
  const c = s.theme.colors;
  const listenFailure = continuous && node ? continuous.error : canonPlayback?.error;
  return (
    <View style={{ flex: 1 }} testID={testID}>
      {readerPlayer && node ? <View style={[readerStyles.appBar, { paddingTop: s.insets.top, backgroundColor: c.background, borderBottomColor: c.border }]} testID="reader-app-bar">
        {menu ? <Pressable accessibilityRole="button" accessibilityLabel="Open navigation menu" onPress={() => menu.open()} testID="reader-app-bar-menu" style={readerStyles.barButton}>
          <Text style={{ color: c.text, fontSize: 22 }}>☰</Text>
        </Pressable> : <View style={readerStyles.barButton} />}
        <Text numberOfLines={1} style={[readerStyles.barTitle, { color: c.text }]} testID="reader-app-bar-title">{node.displayTitle}</Text>
        {continuous?.extendedOn ? <ExtendedLabel theme={s.theme} onOff={continuous.turnOffExtended} testID="reader-extended-label" /> : null}
        <Pressable accessibilityRole="button" accessibilityLabel={continuousHere && clock?.playing ? 'Pause' : 'Listen'} onPress={() => { void listen(); }}
          testID="reader-app-bar-listen" style={readerStyles.barButton}>
          <Text style={{ color: c.accent, fontWeight: '700' }}>{continuousHere && clock?.playing ? 'Pause' : 'Listen'}</Text>
        </Pressable>
      </View> : null}
      {listenError && listenFailure ? <View accessibilityLiveRegion="polite" style={{ paddingTop: readerPlayer ? 8 : s.insets.top + 8, paddingHorizontal: 12 }}>
        <Txt variant="error">{listenFailure}</Txt>
      </View> : null}
      <Reader
        ref={readerRef}
        key={bookId}
        bookId={bookId}
        document={document}
        title={document.title}
        themes={s.themes}
        settingsStore={s.settingsStore}
        progressSync={s.progressSync}
        positionStore={s.progressSync ? undefined : s.positionStore}
        hostComponent={s.hostComponent}
        insets={readerPlayer ? { top: 0, bottom: 0 } : s.insets}
        onBack={onBack}
        onPositionChange={onPosition}
        topActions={topActions}
        insertPages={previewPages}
        {...(readerPlayer ? { renderChapterEnd, renderDocumentEnd, timeLeftLabel } : {})}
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
          timing: timing && timing.loader === loadTiming && timing.index === matchingTrack ? timing.timing : null,
          clock: ours ? clock : null,
        } : null}
      />
    </View>
  );
}

function ReadingUnlock({ offerKey }: { offerKey: string }) {
  const s = useShell();
  const offer = s.offerFor(offerKey);
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 8 }}>
      {offer ? <><Txt variant="heading">{offer.title}</Txt><Txt>{offer.body}</Txt></> : null}
      <Btn label={offer?.cta ?? 'Unlock'} onPress={() => s.showOffer(offerKey)} />
    </View>
  );
}

/** The leaves read in one document (same work, edition and unit as `node`), in tree order, without menu shortcuts. */
function documentLeaves(tree: ContentTreeAnswer, node: TreeNode): TreeNode[] {
  const t = node.target;
  return indexTree(tree).leaves.filter((l) => !l.refId && l.target?.workId === t?.workId && l.target?.editionId === t?.editionId
    && (l.target?.unit ? l.target.path : null) === (t?.unit ? t.path : null));
}

function sameRecording(tree: ContentTreeAnswer, a: string, b: string): boolean {
  const x = findNode(tree, a)?.target;
  const y = findNode(tree, b)?.target;
  return !!x && !!y && x.workId === y.workId && x.editionId === y.editionId && (x.unit ? x.path : null) === (y.unit ? y.path : null);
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
  appBar: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, gap: 4 },
  barButton: { minWidth: 48, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  barTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  end: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, justifyContent: 'center' },
});
