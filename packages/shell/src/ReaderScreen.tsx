import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { Txt } from '@libraryofages/auth';
import type { Annotation, ReadingPosition, Timing } from '@libraryofages/kit-core';
import { useAnnotationAudio, usePlaybackClock, usePlayerOptional } from '@libraryofages/player';
import { Reader, type ReaderAction, type ReaderHandle } from '@libraryofages/reader';
import type { AnnotationsAnswer, AudioAnswer, DocumentAnswer, WorkAnswer } from './content';
import { useShell } from './context';
import { OfferCard } from './Offer';
import { parseRoute } from './route';
import { Page, useLoad } from './screens';

/**
 * The reading screen: one edition of one work in the shared paged reader, every kit feature switched by the vertical's
 * config (verse numbers, notes, editions, read-along). The place lives in the URL (`?at=1:26`), so a refresh or a pasted
 * link opens the same verse. The text owns the screen: no tab bar while reading; the sticky player stays visible, and the reader's own chrome
 * appears on a tap.
 */
export function ReaderScreen({ workId, editionId, at, unit }: { workId: string; editionId: string; at: string | null; unit?: string }) {
  const s = useShell();
  const f = s.config.features;
  const bookId = unit ? `${workId}:${unit}` : workId;
  const work = useLoad<WorkAnswer>(() => s.content.work(workId), [s.content, workId]);
  const doc = useLoad<DocumentAnswer>(() => s.content.document(workId, editionId, unit), [s.content, workId, editionId, unit]);
  const notes = useLoad<AnnotationsAnswer | null>(() => (f.annotations ? s.content.annotations(workId, editionId, unit) : Promise.resolve(null)), [s.content, workId, editionId, unit, f.annotations]);
  const audio = useLoad<AudioAnswer | null>(() => s.content.audio(workId, editionId, unit).catch(() => null), [s.content, workId, editionId, unit]);
  useEffect(() => { for (const a of [work.data, doc.data, notes.data, audio.data]) if (a) s.rememberOffers(a.offers); }, [work.data, doc.data, notes.data, audio.data, s]);

  const player = usePlayerOptional();
  const clock = usePlaybackClock();
  const annotationAudio = useAnnotationAudio();
  const playlist = audio.data?.playlist ?? null;
  const ours = !!(clock && playlist && clock.playlistId === playlist.id);

  // Read-along: the timing of the recording the clock is measuring, fetched when the track changes.
  const [timing, setTiming] = useState<{ index: number; timing: Timing | null } | null>(null);
  const trackIndex = ours ? clock!.trackIndex : null;
  useEffect(() => {
    if (!f.readAlong || trackIndex === null) return;
    let live = true;
    s.content.timing(workId, editionId, trackIndex, unit).then((t) => { if (live) setTiming({ index: trackIndex, timing: t }); }, () => { if (live) setTiming({ index: trackIndex, timing: null }); });
    return () => { live = false; };
  }, [f.readAlong, trackIndex, workId, editionId, unit, s.content]);

  // The place: a link's `?at=` is applied once when the text is first shown; after that the reader's own place is written back to the URL.
  const readerRef = useRef<ReaderHandle>(null);
  const applied = useRef<string | null>(null);
  const onPosition = useCallback((p: ReadingPosition) => {
    const key = `${bookId}|${editionId}`;
    if (applied.current !== key) {
      applied.current = key;
      if (at && readerRef.current?.goToAnchor(at)) return;
    }
    const path = p.anchor?.path ?? null;
    if (path && path !== at) s.navigate({ name: 'read', workId, editionId, unit, at: path }, { replace: true });
  }, [bookId, workId, editionId, unit, at, s]);

  const listen = useCallback(async () => {
    if (!player || !playlist || playlist.tracks.length === 0) return;
    if (ours) { player.toggle(); return; }
    await player.load(playlist);
    player.play();
  }, [player, playlist, ours]);

  const topActions = useMemo<ReaderAction[]>(() => (playlist && playlist.tracks.length
    ? [{ key: 'listen', label: ours && clock?.playing ? 'Pause' : 'Listen', onPress: () => { void listen(); }, active: ours && !!clock?.playing }] : []), [playlist, ours, clock?.playing, listen]);

  const renderOffer = useCallback((key: string | null, _a: Annotation) => <OfferCard offer={s.offerFor(key)} />, [s]);
  const openAnnotationLink = useCallback(async (href: string) => {
    if (/^https:\/\//i.test(href)) {
      await Linking.openURL(href);
      return;
    }
    const destination = parseRoute(href, s.config.shell.tabs);
    if (destination?.name === 'read') {
      s.navigate(destination);
      return;
    }
    throw new Error('This reader route is unavailable.');
  }, [s]);

  if (doc.loading && !doc.data) return <Page testID="shell-reader-loading"><Txt variant="muted">Opening…</Txt></Page>;
  if (!doc.data) return <Page testID="shell-reader-error"><Txt variant="error">{doc.error ?? 'This text could not be opened.'}</Txt></Page>;
  const document = doc.data.document;
  return (
    <View style={{ flex: 1 }} testID="shell-screen-reader">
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
        insets={s.insets}
        onBack={() => { if (!s.back()) s.navigate({ name: 'work', workId }); }}
        onPositionChange={onPosition}
        topActions={topActions}
        verseNumbers={f.verseNumbers}
        annotations={f.annotations ? notes.data?.annotations ?? null : null}
        onAnnotationOpen={() => { if (ours && player?.playing) player.pause(); }}
        onAnnotationLink={openAnnotationLink}
        annotationAudio={f.annotations ? annotationAudio : null}
        renderOffer={renderOffer}
        editions={f.editions ? work.data?.work.editions ?? null : null}
        editionId={editionId}
        onEditionChange={(id) => s.navigate({ name: 'read', workId, editionId: id, unit, at: null }, { replace: true })}
        readAlong={f.readAlong ? { timing: ours && timing && timing.index === trackIndex ? timing.timing : null, clock: ours ? clock : null } : null}
      />
    </View>
  );
}
