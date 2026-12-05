import type { Access, Commercial, Playlist, Track } from '@libraryofages/kit-core';

/**
 * Preview gating (one-app G3c): the player honours a recording's `access` as the server wrote it, and derives nothing.
 * - locked: the track never plays; the player asks the host for the offer.
 * - preview: it plays up to `freeUntilSeconds`. The fade runs over `fadeSeconds` and ends exactly at the cut, so the audio
 *   and the text stop at the same place. Then the commercial (if any, once per app session by default), then the offer.
 * The fade's progress is the furthest of the wall clock and the engine position, so a slow timer or a slow native volume
 * call can only shorten it, never carry the audio past the cut (EC I-EC C B2). A genuine end of a preview clip before the
 * cut (a preview file that is exactly the free share) still leads to the commercial and the offer, never to the next item.
 */
export type PreviewPhase = 'fading' | 'commercial' | 'offer';
export type OfferReason = 'preview-ended' | 'locked';

export interface PreviewGateState {
  phase: PreviewPhase;
  reason: OfferReason;
  /** The gated track. */
  trackId: string;
  /** Where the free part ends (null for a locked track). */
  cutSeconds: number | null;
  offerKey: string | null;
  /** The spot while it plays (for a compact "now playing" line); null otherwise. */
  commercial: Commercial | null;
}

/** How often the commercial plays: once per app session (EC owner rule 2026-11-28), after every preview, or never. */
export type CommercialPolicy = 'once-per-session' | 'every-preview' | 'never';

/** Playlist ids of commercials: `commercial:<id>`. */
export const COMMERCIAL_PLAYLIST_PREFIX = 'commercial:';
export const FADE_STEP_MS = 125;

/**
 * A session is this JS process: from launch to kill. Module level, so a remounted provider does not reset it; killing the
 * app does. Set when a spot starts, so a broken spot still shows the offer and is not retried that session.
 */
let commercialPlayedThisSession = false;
export function commercialUsedThisSession(): boolean { return commercialPlayedThisSession; }
export function markCommercialPlayed(): void { commercialPlayedThisSession = true; }
/** Test-only: a new process. */
export function resetCommercialSessionForTests(): void { commercialPlayedThisSession = false; }

export function trackAccess(track: Track | null | undefined): Access | null { return track?.access ?? null; }
export function isAccessLocked(track: Track | null | undefined): boolean { return trackAccess(track)?.state === 'locked'; }

/** The preview cut of a track (seconds), or null when it plays in full. A preview without a cut plays in full. */
export function previewCut(track: Track | null | undefined): number | null {
  const a = trackAccess(track);
  return a?.state === 'preview' && typeof a.freeUntilSeconds === 'number' && Number.isFinite(a.freeUntilSeconds) ? Math.max(0, a.freeUntilSeconds) : null;
}

/** The fade length before the cut, clamped to what is left of the free part from `from`. */
export function previewFade(track: Track | null | undefined, from: number): number {
  const cut = previewCut(track);
  if (cut === null) return 0;
  const f = trackAccess(track)?.fadeSeconds ?? 0;
  return Math.max(0, Math.min(f, cut - from));
}

/** Fade progress 0..1: the furthest of the wall clock and the engine position. */
export function fadeProgress(fadeSeconds: number, startedAtMs: number, nowMs: number, fromSeconds: number, positionSeconds: number): number {
  if (fadeSeconds <= 0) return 1;
  return Math.min(1, Math.max(0, (nowMs - startedAtMs) / (fadeSeconds * 1000), (positionSeconds - fromSeconds) / fadeSeconds));
}

export function commercialPlaylist(c: Commercial): Playlist {
  const id = `${COMMERCIAL_PLAYLIST_PREFIX}${c.id}`;
  return { id, title: c.label, finishTrackIndex: null,
    tracks: [{ id, index: 0, title: c.label, source: { kind: 'url', url: c.url }, durationSeconds: c.durationSeconds, backMatter: false }] };
}
