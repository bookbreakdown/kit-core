import type { ReactNode } from 'react';
import type { Playlist, ProgressStore, ProgressSync, Theme, Track, TrackSource } from '@libraryofages/kit-core';
import type { NowPlayingRecord, NowPlayingStore } from './nowPlaying';
import type { AudioEngine } from './engine/AudioEngine';
import type { CommercialPolicy, OfferReason, PreviewGateState } from './preview';

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export const JUMP_SECONDS = 15;
/** The forward skip button's default (the standard back-15 / forward-30 pair). Hosts change it with `skipForwardSeconds`. */
export const SKIP_FORWARD_SECONDS = 30;
export type PlayerPanel = 'chapters' | 'sleep' | 'voices';
/** The mini player's height (progress line + row), for layouts that reserve room for it. */
export const MINI_PLAYER_HEIGHT = 62;
export const SAVE_INTERVAL_MS = 5000;
export const FADE_MS = 5000;
/* The link-renewal budget is kit-core's LINK_RECOVERY_POLICY (one implementation for every player; Sentio 505). */

export type SleepTimerSetting = number | 'end-of-chapter' | null;

export interface Voice { id: string; label: string }

export interface PlayerProviderProps {
  theme: Theme;
  /** Where the listening place is kept. Required unless `progressSync` is given. */
  progressStore?: ProgressStore;
  /**
   * Feature flag "progress sync" (OA-SYNC): when given, listening places are kept by this shared sync (device first,
   * then the account server, last write wins) instead of `progressStore`, and pushed when the app goes to the
   * background. Absent = off: the player behaves exactly as before.
   */
  progressSync?: ProgressSync | null;
  /** Local-first resolution (the downloads engine's `resolveLocal`); applied to every track before load. */
  resolveSource?(source: TrackSource): Promise<TrackSource>;
  /** Injected for tests and hosts; defaults to the platform engine. */
  engineFactory?(): AudioEngine;
  voices?: Voice[];
  onSwitchVoice?(id: string): void;
  onTrackBlocked?(index: number): void;
  onPlaylistEnd?(): void;
  onProgressError?(error:unknown):void;
  /**
   * Renew dead track links (expired, rotated, 403/404): the host re-fetches the playlist from its API, which re-checks
   * entitlement, and returns the fresh tracks. The player resumes the same index, position (the seek target when a seek
   * failed), rate, play/pause state and queue. A refreshed track whose `access` is locked, or a preview past its cut, asks
   * for the offer instead of showing an error. Bounded: one renewal until the renewed link has played on (or a minute
   * has passed, for long pauses). Null or a throw leaves the error visible.
   */
  onTrackError?(ctx: { track: Track; index: number; positionMs: number; message: string }): Promise<Track[] | null>;
  /** Milliseconds between progress saves while playing (default 5000). */
  saveIntervalMs?: number;
  /**
   * Preview gating (G3c): a track's `access` asks for the offer (a locked track, or the end of a preview's free part, after
   * the fade and the commercial). The host shows the server's offer block for `offerKey`. The player derives nothing.
   */
  onOfferRequired?(offerKey: string | null, ctx: { trackId: string; reason: OfferReason }): void;
  /** How often a preview's commercial plays (default once per app session). */
  commercialPolicy?: CommercialPolicy;
  /**
   * Host-decided Next (continuous playback across playlists). When given, the Next button, the lock-screen Next and a
   * forward skip past the track's end call this instead of moving inside the playlist, at the end of the playlist too.
   * Absent: today's in-playlist Next (nothing happens past the last track).
   * The natural end of the last track (autoplay) is not routed here: it is `onPlaylistEnd` / `onEnded`, as today.
   */
  onSkipNext?(ctx: SkipContext): void;
  /**
   * Host-decided Previous. The player still restarts the current track (or clip) when more than 3 s in; otherwise the
   * Previous button and the lock-screen Previous call this. Absent: today's in-playlist Previous.
   */
  onSkipPrevious?(ctx: SkipContext): void;
  /**
   * Host-decided continuation when a track (or its clip) finishes on its own. When given, the engine's own advance is off;
   * return true when the host takes over (it moves the player itself: another track, another playlist, or a stop) and the
   * player then neither moves to the next track nor announces the playlist's end. Return false for today's continuation
   * (the next track in the playlist, or the end of the playlist). Absent: today's behaviour.
   */
  onTrackEnd?(ctx: TrackEndContext): boolean;
  /** Seconds the forward skip button jumps (default 30). The back button is always 15 s. */
  skipForwardSeconds?: number;
  /** Artwork shown when a track's `artworkUrl` (and its own `artworkFallbackUrl`) is missing or fails to load. */
  artworkFallbackUrl?: string;
  /**
   * The remaining-time figure, shown identically in the mini and the full player (e.g. "20 min left in Genesis").
   * Absent or null: the full player shows today's "-mm:ss" left in the track (or clip) and the mini player shows none.
   */
  remainingLabel?(ctx: RemainingContext): string | null;
  /**
   * A small notice over the mini and full player, above the controls (e.g. "Now playing Exodus"). It never intercepts
   * touches outside itself. The host decides when it appears and goes (pass null to hide).
   */
  notice?: ReactNode;
  /**
   * Where the "now playing" record is kept (one per app, e.g. `kvNowPlayingStore(kv, "<appKey>:player:now-playing")`).
   * Saved with the listening place: every few seconds while playing, on every pause, track change and backgrounding.
   * Absent: no record (today's behaviour).
   */
  nowPlayingStore?: NowPlayingStore | null;
  /**
   * Rebuild the player at launch: the host fetches the record's playlist again (from `record.playlistRef`). The player
   * then shows it paused at the record's time; it never starts playing by itself. Null, a throw, a missing track or a
   * locked track discards the record. Also used to give a re-attached audio service's queue its full playlist.
   */
  restore?(record: NowPlayingRecord): Promise<Playlist | null>;
  children: ReactNode;
}

export interface SkipContext {
  playlistId: string | null;
  index: number;
  /** Engine position in the recording (absolute seconds, not clip-relative). */
  positionSeconds: number;
  /** `control`: the player's button or `skipNext()`/`skipPrev()`; `remote`: lock screen, notification or headset; `jump`: the forward skip ran past the end. */
  source: 'control' | 'remote' | 'jump';
}

export interface TrackEndContext {
  playlistId: string;
  index: number;
  /** Engine position in the recording (absolute seconds). */
  positionSeconds: number;
}

export interface RemainingContext {
  playlist: Playlist;
  track: Track | null;
  index: number;
  /** Absolute seconds in the recording. */
  positionSeconds: number;
  durationSeconds: number;
  /** Seconds left in the track, or in its clip. */
  trackRemainingSeconds: number;
}

/** Presentation options the host set on the provider, read by the mini and full player. */
export interface PlayerUiOptions {
  skipBackSeconds: number;
  skipForwardSeconds: number;
  artworkFallbackUrl: string | null;
  /** The host's remaining-time figure for the current place, or null. */
  remainingLabel: string | null;
  notice: ReactNode;
}

export interface SleepTimerState {
  setting: SleepTimerSetting;
  /** Wall-clock end for a minutes timer. */
  endsAt: number | null;
}

export interface PlayerState {
  playlist: Playlist | null;
  index: number;
  positionSeconds: number;
  durationSeconds: number;
  playing: boolean;
  rate: number;
  sleepTimer: SleepTimerState;
  /** The index the host refused, until the next successful track change. */
  blockedIndex: number | null;
  loaded: boolean;
  expanded: boolean;
  /** The full player's panel to show when it opens (e.g. the reader's Chapters button). */
  openPanel: PlayerPanel | null;
  fading: boolean;
  /**
   * Present after an opt-in recovery fails (omitted for legacy hosts), and `AUDIO_START_ERROR` ("Audio couldn't start.
   * Tap to try again.") when the audio engine could not be set up; `retry()` (or Play) tries again.
   */
  error?: string | null;
  /** Preview gating (G3c): fading to the cut, the commercial playing, or the offer due. Null when no gate is active. */
  preview: PreviewGateState | null;
}

export interface PlayerApi {
  markManualControl(): void;
  load(playlist: Playlist, start?: { trackIndex: number; positionSeconds: number }): Promise<void>;
  play(options?: { preserveFollow?: boolean; resumeFromPlayer?: boolean }): void;
  pause(): void;
  toggle(): void;
  seek(seconds: number): void;
  jump(deltaSeconds: number): void;
  setRate(rate: number): void;
  cycleRate(): void;
  skipNext(): void;
  skipPrev(): void;
  /** `automatic`: the host moves on by itself. Without it the listener chose this chapter, and the place counts from there. */
  goTo(index: number, positionSeconds?: number, options?: { automatic?: boolean }): void;
  setSleepTimer(setting: SleepTimerSetting): void;
  switchPlaylist(playlist: Playlist): Promise<void>;
  setExpanded(expanded: boolean, panel?: PlayerPanel): void;
  close(): Promise<void>;
  currentTrack(): Track | null;
  /** Preview gating (G3c): end the commercial now; the offer follows. */
  skipCommercial(): void;
  /** "Not now" on the offer: the narration stays where the free part ended; Play asks for the offer again. */
  dismissOffer(): void;
  /** After an unlock, the host passes the same recording as the server now answers it; playing resumes at the cut. */
  continueAfterUnlock(playlist: Playlist): Promise<void>;
  /** A genuine end of a playlist (never a preview's cut, never the commercial). Returns the unsubscribe. */
  onEnded(listener: (playlistId: string) => void): () => void;
  /** After "Audio couldn't start": set the engine up again and play. A no-op when nothing failed. */
  retry(): void;
}

export type PlayerContextValue = PlayerState & PlayerApi & {
  voices: Voice[];
  switchVoice(id: string): void;
  controlRevision: number;
  playRevision: number;
  resumeFromPlayer: boolean;
  ui: PlayerUiOptions;
};
