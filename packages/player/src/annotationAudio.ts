import { useCallback, useMemo, useRef } from 'react';
import type { Annotation, AnnotationAudio, Playlist } from '@libraryofages/kit-core';
import { usePlayerOptional } from './PlayerProvider';

/** Playlist ids of note audio: `note:<annotation id>`. */
export const NOTE_PLAYLIST_PREFIX = 'note:';

/**
 * A note's audio as a one-track playlist, or null when it has none to play. A locked note never plays, whatever it carries:
 * access is the server's, and the reader and player only follow it.
 */
export function annotationPlaylist(a: Annotation): Playlist | null {
  if (a.access.state === 'locked' || !a.audioUrl) return null;
  return {
    id: `${NOTE_PLAYLIST_PREFIX}${a.id}`,
    title: a.title,
    tracks: [{ id: `${NOTE_PLAYLIST_PREFIX}${a.id}`, index: 0, title: a.title, source: { kind: 'url', url: a.audioUrl }, durationSeconds: 0, backMatter: false }],
    finishTrackIndex: null,
  };
}

export interface AnnotationAudioControl extends AnnotationAudio {
  /** Reload what was playing before the first note (paused, at the place it was left). False when there is nothing to return to. */
  returnToNarration(): Promise<boolean>;
}

/**
 * Note audio through the shared player (kit feature annotations, any app): pass it to the reader as `annotationAudio`.
 * Playing a note loads it in place of the narration and remembers where the narration was, so `returnToNarration`
 * puts it back. Outside a PlayerProvider it does nothing.
 */
export function useAnnotationAudio(): AnnotationAudioControl {
  const player = usePlayerOptional();
  const ref = useRef(player); ref.current = player;
  const back = useRef<{ playlist: Playlist; trackIndex: number; positionSeconds: number } | null>(null);
  const loadedId = player?.loaded && player.playlist ? player.playlist.id : null;
  const playingId = loadedId && loadedId.startsWith(NOTE_PLAYLIST_PREFIX) ? loadedId.slice(NOTE_PLAYLIST_PREFIX.length) : null;

  const play = useCallback((a: Annotation) => {
    const p = ref.current;
    const list = annotationPlaylist(a);
    if (!p || !list) return;
    if (p.playlist && p.loaded && !p.playlist.id.startsWith(NOTE_PLAYLIST_PREFIX)) {
      back.current = { playlist: p.playlist, trackIndex: p.index, positionSeconds: p.positionSeconds };
    }
    void p.load(list, { trackIndex: 0, positionSeconds: 0 }).then(() => ref.current?.play());
  }, []);

  const returnToNarration = useCallback(async () => {
    const p = ref.current;
    const b = back.current;
    if (!p || !b) return false;
    back.current = null;
    p.pause();
    await p.load(b.playlist, { trackIndex: b.trackIndex, positionSeconds: b.positionSeconds });
    return true;
  }, []);

  return useMemo(() => ({ play, playingId, returnToNarration }), [play, playingId, returnToNarration]);
}
