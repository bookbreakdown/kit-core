import { useEffect, useRef } from 'react';
import { followAt, followKey, type FollowTarget, type PlaybackClock, type ReadAlongToken } from '@libraryofages/kit-core';
import { useNarrationClock } from './useNarrationClock';

/**
 * Runs the narration clock (engine samples, interpolated every 50 ms) in its own small component, so the reader
 * re-renders only when the followed word, or the page-sized step inside a block, changes.
 */
export function FollowClock({ tokens, clock, onTarget }: { tokens: ReadAlongToken[]; clock: PlaybackClock; onTarget(t: FollowTarget | null): void }) {
  const seconds = useNarrationClock(clock.positionSeconds, clock.playing, clock.rate);
  const target = followAt(tokens, seconds);
  const key = followKey(target);
  const last = useRef<string | null>(null);
  const onTargetRef = useRef(onTarget); onTargetRef.current = onTarget;
  useEffect(() => { if (last.current !== key) { last.current = key; onTargetRef.current(target); } });
  return null;
}
