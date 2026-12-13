import { createContext, useContext, type ReactNode } from 'react';
import type { RemainingContext, SkipContext, TrackEndContext } from '@libraryofages/player';

/**
 * The player's host hooks that continuous playback (Chunk 9) supplies. The player provider sits above the navigator in
 * the shell, so the hooks travel up through this bridge: `ContinuousPlayback` registers them while it is active and
 * clears them when it is not, and the shell passes them to `PlayerProvider`. Nothing registered = no props = the player
 * exactly as before.
 */
export interface PlayerHostHooks {
  onSkipNext(ctx: SkipContext): void;
  onSkipPrevious(ctx: SkipContext): void;
  onTrackEnd(ctx: TrackEndContext): boolean;
  remainingLabel(ctx: RemainingContext): string | null;
  notice: ReactNode;
  artworkFallbackUrl?: string;
}

export const PlayerHostBridge = createContext<((hooks: PlayerHostHooks | null) => void) | null>(null);

export function usePlayerHostBridge(): ((hooks: PlayerHostHooks | null) => void) | null {
  return useContext(PlayerHostBridge);
}
