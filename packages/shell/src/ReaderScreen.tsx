import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { Txt } from '@libraryofages/auth';
import type { Annotation, ReadingPosition, Timing } from '@libraryofages/kit-core';
import { useAnnotationAudio, usePlaybackClock, usePlayerOptional } from '@libraryofages/player';
import { Reader, type ReaderAction, type ReaderHandle } from '@libraryofages/reader';
import type { AnnotationsAnswer, AudioAnswer, DocumentAnswer, WorkAnswer } from './content';
import { useShell } from './context';
import { OfferCard } from './Offer';
import { Page, useLoad } from './screens';

/**
 * The reading screen: one edition of one work in the shared paged reader, every kit feature switched by the vertical's
 * config (verse numbers, notes, editions, read-along). The place lives in the URL (`?at=1:26`), so a refresh or a pasted
 * link opens the same verse. The text owns the screen: no tab bar or mini player while reading; the reader's own chrome
 * appears on a tap.
 */
export function ReaderScreen({ workId, editionId, at }: { workId: string; editionId: string; at: string | null }) {
  const s = useShell();
  const f = s.config.features;
  const work = useLoad<WorkAnswer>(() => s.content.work(workId), [s.content, workId]);
  const doc = useLoad<DocumentAnswer>(() => s.content.document(workId, editionId), [s.content, workId, editionId]);
  const notes = useLoad<AnnotationsAnswer | null>(() => (f.annotations ? s.content.annotations(workId, editionId) : Promise.resolve(null)), [s.content, workId, editionId, f.annotations]);
  const audio = useLoad<AudioAnswer | null>(() => s.content.audio(workId, editionId).catch(() => null), [s.content, workId, editionId]);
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
    s.content.timing(workId, editionId, trackIndex).then((t) => { if (live) setTiming({ index: trackIndex, timing: t }); }, () => { if (live) setTiming({ index: trackIndex, timing: null }); });
    return () => { live = false; };
  }, [f.readAlong, trackIndex, workId, editionId, s.content]);

  // The place: a link's `?at=` is applied once when the text is first shown; after that the reader's own place is written back to the URL.
  const readerRef = useRef<ReaderHandle>(null);
  const applied = useRef<string | null>(null);
  const chapterRef = useRef(0);
  const onPosition = useCallback((p: ReadingPosition) => {
    chapterRef.current = p.chapterIndex;
    const key = `${workId}|${editionId}`;
    if (applied.current !== key) {
      applied.current = key;
      if (at && readerRef.current?.goToAnchor(at)) return;
    }
    const path = p.anchor?.path ?? null;
    if (path && path !== at) s.navigate({ name: 'read', workId, editionId, at: path }, { replace: true });
  }, [workId, editionId, at, s]);

  const listen = useCallback(async () => {
    if (!player || !playlist || playlist.tracks.length === 0) return;
    if (ours) { player.toggle(); return; }
    const chapters = doc.data?.document.chapters.length ?? 0;
    const trackIndex = playlist.tracks.length === chapters ? Math.min(chapterRef.current, playlist.tracks.length - 1) : 0;
    await player.load(playlist, { trackIndex, positionSeconds: 0 });
    player.play();
  }, [player, playlist, ours, doc.data]);

  const topActions = useMemo<ReaderAction[]>(() => (playlist && playlist.tracks.length
    ? [{ key: 'listen', label: ours && clock?.playing ? 'Pause' : 'Listen', onPress: () => { void listen(); }, active: ours && !!clock?.playing }] : []), [playlist, ours, clock?.playing, listen]);

  const renderOffer = useCallback((key: string | null, _a: Annotation) => <OfferCard offer={s.offerFor(key)} />, [s]);

  if (doc.loading && !doc.data) return <Page testID="shell-reader-loading"><Txt variant="muted">Opening…</Txt></Page>;
  if (!doc.data) return <Page testID="shell-reader-error"><Txt variant="error">{doc.error ?? 'This text could not be opened.'}</Txt></Page>;
  const document = doc.data.document;
  return (
    <View style={{ flex: 1 }} testID="shell-screen-reader">
      <Reader
        ref={readerRef}
        bookId={workId}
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
        annotationAudio={f.annotations ? annotationAudio : null}
        renderOffer={renderOffer}
        editions={f.editions ? work.data?.work.editions ?? null : null}
        editionId={editionId}
        onEditionChange={(id) => s.navigate({ name: 'read', workId, editionId: id, at: null }, { replace: true })}
        readAlong={f.readAlong ? { timing: ours && timing && timing.index === trackIndex ? timing.timing : null, clock: ours ? clock : null } : null}
      />
    </View>
  );
}
