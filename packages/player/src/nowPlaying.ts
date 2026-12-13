import type { PlaylistRef } from '@libraryofages/kit-core';

/**
 * Continuous Bible navigation, Chunk 9b: the "now playing" record. The listening position alone (kept per playlist by the
 * progress store) cannot rebuild the player after the app's process is killed, because nothing said which recording was
 * current. This record does: the host's way back to the playlist (`playlistRef`), the playlist id, the track, the time,
 * the speed and whether it was playing. At launch the provider asks the host to fetch the playlist again (`restore`) and
 * rebuilds the mini player paused at that time. A record that cannot be restored is discarded, never kept as an empty
 * player.
 */
export interface NowPlayingRecord {
  v: 1;
  playlistRef: PlaylistRef | null;
  playlistId: string;
  /** The playlist's title, for a player re-attached to a running audio service when the host cannot fetch it again. */
  title: string;
  trackIndex: number;
  positionSeconds: number;
  rate: number;
  playing: boolean;
  /** Epoch milliseconds. */
  savedAt: number;
}

/** Where the record is kept (one per app). `load` returns the raw stored text; the provider validates it. */
export interface NowPlayingStore {
  load(): Promise<string | null>;
  save(json: string): Promise<void>;
  clear(): Promise<void>;
}

/** The record from stored text, or null when it is missing, corrupt or partial (the caller then discards it). */
export function parseNowPlaying(raw: string | null | undefined): NowPlayingRecord | null {
  if (!raw) return null;
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return null; }
  if (!j || typeof j !== 'object') return null;
  const r = j as Record<string, unknown>;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (r.v !== 1 || typeof r.playlistId !== 'string' || !r.playlistId) return null;
  if (!num(r.trackIndex) || (r.trackIndex as number) < 0 || !num(r.positionSeconds) || (r.positionSeconds as number) < 0) return null;
  const ref = r.playlistRef;
  if (ref !== null && ref !== undefined && (typeof ref !== 'object' || Array.isArray(ref))) return null;
  return {
    v: 1,
    playlistRef: (ref as PlaylistRef | undefined) ?? null,
    playlistId: r.playlistId,
    title: typeof r.title === 'string' ? r.title : '',
    trackIndex: Math.floor(r.trackIndex as number),
    positionSeconds: r.positionSeconds as number,
    rate: num(r.rate) && (r.rate as number) > 0 ? (r.rate as number) : 1,
    playing: r.playing === true,
    savedAt: num(r.savedAt) ? (r.savedAt as number) : 0,
  };
}

/** A record store over a device key/value store (the shell's `kv`), under one key per app. */
export function kvNowPlayingStore(kv: { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void>; del?(k: string): Promise<void> }, key: string): NowPlayingStore {
  return {
    load: () => kv.get(key),
    save: (json) => kv.set(key, json),
    clear: async () => { if (kv.del) await kv.del(key); else await kv.set(key, ''); },
  };
}

/** The readable error when the audio engine cannot be set up (shown in the mini and full player with a retry tap). */
export const AUDIO_START_ERROR = "Audio couldn't start. Tap to try again.";

/** The id of a playlist rebuilt from a running audio service's queue when the host could not fetch it again. */
export const ATTACHED_PLAYLIST_ID = 'native:attached';

// --- test hook (acceptance check 30) -------------------------------------------------------------------------------------
// Forces the next N engine setups to fail, so the error and the retry can be seen on a device. Inert in production
// builds: it only counts when `__DEV__` is true (a development build) or under Jest.
let forcedSetupFailures = 0;

function hookEnabled(): boolean {
  const dev = (globalThis as { __DEV__?: boolean }).__DEV__;
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return dev === true || !!env?.JEST_WORKER_ID;
}

/** Test hook: make the next `count` engine setups fail. No effect in production builds. */
export function forceEngineSetupFailures(count: number): void {
  forcedSetupFailures = hookEnabled() ? Math.max(0, Math.floor(count) || 0) : 0;
}

/** Called before each engine setup: true when a forced failure is due (and counts it). */
export function consumeForcedSetupFailure(): boolean {
  if (forcedSetupFailures <= 0 || !hookEnabled()) return false;
  forcedSetupFailures -= 1;
  return true;
}
