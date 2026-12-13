import type { Track } from '@libraryofages/kit-core';

/**
 * The part of a recording a track plays: its `clip`, or the whole file. `end` falls back to the engine's duration.
 * A malformed clip (end not after start) is ignored.
 */
export function clipWindow(track: Track | null | undefined, durationSeconds: number): { start: number; end: number; clipped: boolean } {
  const c = track?.clip;
  if (c && Number.isFinite(c.startSeconds) && Number.isFinite(c.endSeconds) && c.endSeconds > c.startSeconds && c.startSeconds >= 0) {
    return { start: c.startSeconds, end: c.endSeconds, clipped: true };
  }
  return { start: 0, end: durationSeconds, clipped: false };
}

/** Where to start a track: a clipped track never starts before its clip or at/after its end. */
export function clipStart(track: Track | null | undefined, positionSeconds: number): number {
  const w = clipWindow(track, Number.POSITIVE_INFINITY);
  if (!w.clipped) return positionSeconds;
  return positionSeconds < w.start || positionSeconds >= w.end ? w.start : positionSeconds;
}

/** Position and duration as the listener sees them: relative to the clip. */
export function displayTimes(track: Track | null | undefined, positionSeconds: number, durationSeconds: number): { position: number; duration: number } {
  const w = clipWindow(track, durationSeconds);
  if (!w.clipped) return { position: positionSeconds, duration: durationSeconds };
  const duration = w.end - w.start;
  return { position: Math.max(0, Math.min(duration, positionSeconds - w.start)), duration };
}
