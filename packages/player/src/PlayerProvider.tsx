import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { ListeningPosition, PlaybackClock, Playlist, Track } from '@libraryofages/kit-core';
import { LinkRecovery, resumePlace } from '@libraryofages/kit-core';
import type { AudioEngine, RemoteCommand } from './engine/AudioEngine';
import { createEngine } from './engine/createEngine';
import {
  COMMERCIAL_PLAYLIST_PREFIX, FADE_STEP_MS, commercialPlaylist, commercialUsedThisSession, fadeProgress, isAccessLocked, markCommercialPlayed,
  previewCut, previewFade, type OfferReason, type PreviewGateState,
} from './preview';
import { FADE_MS, JUMP_SECONDS, SAVE_INTERVAL_MS, SKIP_FORWARD_SECONDS, SPEEDS, type PlayerApi, type PlayerContextValue, type PlayerPanel, type PlayerProviderProps, type PlayerState, type PlayerUiOptions, type SkipContext, type SleepTimerSetting } from './types';
import { clipStart, clipWindow, displayTimes } from './clip';
import { ATTACHED_PLAYLIST_ID, AUDIO_START_ERROR, consumeForcedSetupFailure, parseNowPlaying, type NowPlayingRecord } from './nowPlaying';

/** A load whose engine setup failed: kept so a tap on Play (or the error) retries it. */
type PendingLoad = { playlist: Playlist; start: { trackIndex: number; positionSeconds: number; rate?: number } };
class EngineSetupError extends Error {}

const PlayerContext = createContext<PlayerContextValue | null>(null);

const INITIAL: PlayerState = {
  playlist: null, index: 0, positionSeconds: 0, durationSeconds: 0, playing: false, rate: 1,
  sleepTimer: { setting: null, endsAt: null }, blockedIndex: null, loaded: false, expanded: false, openPanel: null, fading: false, preview: null,
};

/**
 * Audible-feel player logic above an `AudioEngine`: queue position, progress cadence, ±15 s,
 * speed, sleep timer with fade, voice switch keeping the place, blocked tracks, end detection.
 */
export function PlayerProvider(props: PlayerProviderProps) {
  const { theme, progressStore: progressStoreProp, progressSync = null, resolveSource, engineFactory, voices = [], onSwitchVoice, onTrackBlocked, onPlaylistEnd, onProgressError, onTrackError, saveIntervalMs = SAVE_INTERVAL_MS, onOfferRequired, commercialPolicy = 'once-per-session', onSkipNext, onSkipPrevious, onTrackEnd, skipForwardSeconds = SKIP_FORWARD_SECONDS, artworkFallbackUrl, remainingLabel, notice = null, nowPlayingStore = null, restore, children } = props;
  void theme;
  // Progress sync (OA-SYNC) behind its flag: the shared sync keeps listening places when the host turns it on.
  const progressStore = useMemo(() => {
    if (progressSync) return progressSync.listeningStore();
    if (!progressStoreProp) throw new Error('PlayerProvider needs a progressStore, or progressSync when progress sync is on.');
    return progressStoreProp;
  }, [progressSync, progressStoreProp]);
  const engine = useRef<AudioEngine | null>(null);
  const [state, setState] = useState<PlayerState>(INITIAL);
  const [controlRevision, setControlRevision] = useState(0);
  const [playIntent, setPlayIntent] = useState({ playRevision: 0, resumeFromPlayer: false });
  const markManualControl = useCallback(() => setControlRevision((n) => n + 1), []);
  const stateRef = useRef(state);
  stateRef.current = state;
  // Engine truth, updated synchronously by engine events; React state lags by a render.
  const live = useRef({ index: 0, positionSeconds: 0, durationSeconds: 0, rate: 1, playing: false });
  // Link renewal (Sentio 505): the budget, stale-result guard and resume rules are kit-core's LinkRecovery, the one
  // implementation every player uses (mf_340). This provider supplies only the engine calls and the app's renewal hook.
  const recovery = useRef<LinkRecovery>(null as unknown as LinkRecovery);
  if (!recovery.current) recovery.current = new LinkRecovery();
  const handleError = useRef<(message: string) => void>(() => {});
  const seekRef = useRef<(seconds: number) => void>(() => {});
  const resolvedTracks = useRef<Track[]>([]);
  const playRequested = useRef(false);
  const endedFor = useRef<string | null>(null);
  const fadeTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const cbs = useRef({ onTrackBlocked, onPlaylistEnd, onProgressError, onSwitchVoice, resolveSource, onTrackError, onOfferRequired, commercialPolicy, onSkipNext, onSkipPrevious, onTrackEnd, restore, nowPlayingStore });
  cbs.current = { onTrackBlocked, onPlaylistEnd, onProgressError, onSwitchVoice, resolveSource, onTrackError, onOfferRequired, commercialPolicy, onSkipNext, onSkipPrevious, onTrackEnd, restore, nowPlayingStore };
  // Host-decided continuation (`onTrackEnd`): the key of the track whose end the host took over, so the playlist's own end
  // path (the engine's 'ended' after it) does not run as well.
  const hostEnded = useRef<{ key: string; at: number } | null>(null);
  const hostEndedRecently = (key: string) => hostEnded.current?.key === key && Date.now() - hostEnded.current.at < 3000;
  // Chunk 9b. A load whose engine setup failed (retried by Play or the error's tap); `suppressRetry` keeps the host's own
  // play() right after that failed load from retrying at once, so the error is seen; a restore at launch in flight
  // (`restoreGen` is bumped by any host load or close, which then wins).
  const pendingLoad = useRef<PendingLoad | null>(null);
  const forwardRef = useRef(skipForwardSeconds);
  forwardRef.current = skipForwardSeconds;
  const suppressRetry = useRef(false);
  const restoreGen = useRef(0);
  // Clips (Track.clip): the key of the track whose clip end was already handled, so the end path runs once.
  const clipDone = useRef<string | null>(null);
  const skipApi = useRef<{ next(source: SkipContext['source']): void; prev(source: SkipContext['source']): void }>({ next: () => {}, prev: () => {} });
  // Preview gating (G3c; see preview.ts). `gate` mirrors state.preview synchronously; `resume` is the narration to put back
  // after the commercial; `ending` makes the cut happen once however many end signals arrive.
  const gate = useRef<PreviewGateState | null>(null);
  const previewFadeTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const resume = useRef<{ playlist: Playlist; index: number; cut: number; rate: number } | null>(null);
  const ending = useRef(false);
  // The commercial's load in flight: a host load or close waits for it, and a Skip during it is applied once it lands, so a
  // late-finishing spot can never start under the offer or under the next recording. `gateGen` invalidates it.
  const gateGen = useRef(0);
  const commercialLoading = useRef<Promise<void> | null>(null);
  const skipRequested = useRef(false);
  /** The last offer asked for, kept through "Not now", so an unlock resumes at the exact cut. Cleared by a host load. */
  const lastOffer = useRef<PreviewGateState | null>(null);
  const endListeners = useRef(new Set<(playlistId: string) => void>());
  const playApi = useRef<PlayerApi['play']>(() => {});
  // Gate operations that need `load` (defined below with the api); engine handlers reach them through this ref.
  const gateOps = useRef<{ onProgress(p: { index: number; positionSeconds: number; playing: boolean }): void; endPreview(): Promise<void>; finishCommercial(): Promise<void>; clamp(seconds: number): number }>({
    onProgress: () => {}, endPreview: async () => {}, finishCommercial: async () => {}, clamp: (x) => x,
  });

  const getEngine = useCallback((): AudioEngine => {
    if (!engine.current) engine.current = engineFactory ? engineFactory() : createEngine();
    return engine.current;
  }, [engineFactory]);

  // --- persistence ------------------------------------------------------------------------
  // `record` false: the listening place only (closing the player clears the "now playing" record instead).
  const save = useCallback((record: unknown = true) => {
    const s = stateRef.current;
    if (!s.playlist || !s.loaded || s.playlist.id.startsWith(COMMERCIAL_PLAYLIST_PREFIX) || s.playlist.id === ATTACHED_PLAYLIST_ID) return;
    const l = live.current;
    const p: ListeningPosition = { trackIndex: l.index, positionSeconds: Math.floor(l.positionSeconds), rate: l.rate };
    void progressStore.save(s.playlist.id, p).catch(error=>cbs.current.onProgressError?.(error));
    // The "now playing" record (Chunk 9b): which recording is current, so a restarted app can rebuild the player.
    const store = cbs.current.nowPlayingStore;
    if (store && record !== false) {
      const nowPlaying: NowPlayingRecord = {
        v: 1, playlistRef: s.playlist.ref ?? null, playlistId: s.playlist.id, title: s.playlist.title, trackIndex: l.index,
        positionSeconds: Math.max(0, Math.round(l.positionSeconds * 10) / 10), rate: l.rate, playing: l.playing || playRequested.current, savedAt: Date.now(),
      };
      void store.save(JSON.stringify(nowPlaying)).catch(error=>cbs.current.onProgressError?.(error));
    }
  }, [progressStore]);

  useEffect(() => {
    const id = setInterval(() => { if (stateRef.current.playing) save(); }, saveIntervalMs);
    return () => clearInterval(id);
  }, [save, saveIntervalMs]);

  // However it stopped (a call, a lost headset), the place it stopped at is the one kept.
  const wasPlaying = useRef(false);
  useEffect(() => { if (wasPlaying.current && !state.playing) save(); wasPlaying.current = state.playing; }, [state.playing, save]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => { if (next !== 'active') { save(); void progressSync?.flush(); } });
    return () => sub.remove();
  }, [save, progressSync]);

  // The engine lives as long as the provider. Only a real unmount detaches it (the audio service keeps playing); a sign-in or
  // a progress-sync change (new `save` / `progressSync`) never does (Chunk 9b: the cleanup used to run on every such change).
  const latestPersist = useRef({ save, progressSync });
  latestPersist.current = { save, progressSync };
  useEffect(() => () => {
    recovery.current.reset();
    latestPersist.current.save();
    void latestPersist.current.progressSync?.flush();
    engine.current?.destroy();
    engine.current = null;
  }, []);

  // --- sleep timer ------------------------------------------------------------------------
  /** The engine pauses at a track's end when the host decides what comes after it. */
  const syncAutoAdvance = useCallback((track: Track | null | undefined) => {
    getEngine().setAutoAdvance(!cbs.current.onTrackEnd && stateRef.current.sleepTimer.setting !== 'end-of-chapter' && previewCut(track) === null);
  }, [getEngine]);
  const stopFade = useCallback(() => {
    if (fadeTimer.current) { clearInterval(fadeTimer.current); fadeTimer.current = null; }
  }, []);

  const finishSleep = useCallback(() => {
    stopFade();
    playRequested.current = false;
    // Clear the deadline first, since the pause can itself report a new playback sample.
    stateRef.current = { ...stateRef.current, sleepTimer: { setting: null, endsAt: null } };
    void getEngine().pause();
    void getEngine().setVolume(1);
    syncAutoAdvance(stateRef.current.playlist?.tracks[live.current.index]);
    setState((s) => ({ ...s, sleepTimer: { setting: null, endsAt: null }, fading: false, playing: false }));
    save();
  }, [getEngine, save, stopFade, syncAutoAdvance]);

  const startFade = useCallback((endsAt: number) => {
    if (fadeTimer.current) return;
    setState((s) => ({ ...s, fading: true }));
    fadeTimer.current = setInterval(() => {
      const left = endsAt - Date.now();
      if (left <= 0) { finishSleep(); return; }
      void getEngine().setVolume(Math.max(0, Math.min(1, left / FADE_MS)));
    }, 250);
  }, [finishSleep, getEngine]);

  const checkSleep = useCallback(() => {
    const { endsAt } = stateRef.current.sleepTimer;
    if (endsAt === null) return;
    const remaining = endsAt - Date.now();
    if (remaining <= 0) finishSleep();
    else if (remaining <= FADE_MS && live.current.playing) startFade(endsAt);
  }, [finishSleep, startFade]);

  useEffect(() => {
    const id = setInterval(checkSleep, 250);
    const sub = AppState.addEventListener('change', checkSleep);
    return () => { clearInterval(id); sub.remove(); stopFade(); };
  }, [checkSleep, stopFade]);

  const setSleepTimer = useCallback((setting: SleepTimerSetting) => {
    stopFade();
    void getEngine().setVolume(1);
    const sleepTimer = { setting, endsAt: typeof setting === 'number' ? Date.now() + setting * 60_000 : null };
    stateRef.current = { ...stateRef.current, sleepTimer };
    syncAutoAdvance(stateRef.current.playlist?.tracks[live.current.index]);
    setState((s) => ({ ...s, fading: false, sleepTimer }));
  }, [getEngine, stopFade, syncAutoAdvance]);

  // --- preview gating (G3c) -------------------------------------------------------------
  const setGate = useCallback((g: PreviewGateState | null) => {
    gate.current = g;
    setState((s) => (s.preview === g ? s : { ...s, preview: g }));
  }, []);
  const stopPreviewFade = useCallback(() => {
    if (previewFadeTimer.current) { clearInterval(previewFadeTimer.current); previewFadeTimer.current = null; }
  }, []);
  const askOffer = useCallback((track: Track, reason: OfferReason) => {
    const offerKey = track.access?.offerKey ?? null;
    const g: PreviewGateState = { phase: 'offer', reason, trackId: track.id, cutSeconds: reason === 'locked' ? null : previewCut(track), offerKey, commercial: null };
    lastOffer.current = g;
    setGate(g);
    cbs.current.onOfferRequired?.(offerKey, { trackId: track.id, reason });
  }, [setGate]);
  const resetGate = useCallback(() => {
    stopPreviewFade();
    if (gate.current?.phase === 'fading') void getEngine().setVolume(1).catch(() => {});
    gateGen.current += 1;
    skipRequested.current = false;
    resume.current = null;
    ending.current = false;
    lastOffer.current = null;
    if (gate.current) setGate(null);
  }, [getEngine, setGate, stopPreviewFade]);

  // --- engine wiring ----------------------------------------------------------------------
  const goTo = useCallback((index: number, positionSeconds = 0) => {
    const s = stateRef.current;
    if (!s.playlist) return;
    const track = s.playlist.tracks[index];
    if (!track) return;
    if (track.blocked) { setState((p) => ({ ...p, blockedIndex: index })); cbs.current.onTrackBlocked?.(index); return; }
    if (isAccessLocked(track)) { setState((p) => ({ ...p, blockedIndex: index })); cbs.current.onTrackBlocked?.(index); askOffer(track, 'locked'); return; }
    recovery.current.moved(); // the listener chose another place: a running renewal is dropped, the new one has a fresh budget
    positionSeconds = clipStart(track, positionSeconds); // a clipped track starts at its clip
    clipDone.current = null;
    live.current = { ...live.current, index, positionSeconds };
    void getEngine().skipTo(index, positionSeconds);
  }, [getEngine, askOffer]);

  /** The listener picks a chapter: from there on the place counts, even where the account's saved place is further on. */
  const chooseTrack = useCallback((index: number, positionSeconds = 0, options: { automatic?: boolean } = {}) => {
    const track = stateRef.current.playlist?.tracks[index];
    if (!options.automatic && track && !track.blocked && !isAccessLocked(track)) progressStore.begun?.(stateRef.current.playlist!.id);
    goTo(index, positionSeconds);
  }, [goTo, progressStore]);

  /** A genuine end of the playlist: `onPlaylistEnd` and the `onEnded` listeners, once per load. */
  const announceEnd = useCallback(() => {
    const key = stateRef.current.playlist?.id ?? null;
    if (key && endedFor.current !== key) { endedFor.current = key; cbs.current.onPlaylistEnd?.(); for (const l of [...endListeners.current]) l(key); }
  }, []);

  /**
   * A track (or its clip) finished on its own. With `onTrackEnd` the host decides what follows: true = it took over (the
   * player neither moves on nor announces the playlist's end). False = the player continues as without the prop.
   */
  const hostContinues = useCallback((index: number): boolean => {
    const host = cbs.current.onTrackEnd;
    const s = stateRef.current;
    if (!host || !s.playlist) return false;
    const key = `${s.playlist.id}:${index}`;
    if (hostEndedRecently(key)) return true; // a clip's end, then its file's end: one continuation
    if (!host({ playlistId: s.playlist.id, index, positionSeconds: live.current.positionSeconds })) return false;
    hostEnded.current = { key, at: Date.now() };
    return true;
  }, []);
  const continueInPlaylist = useCallback((index: number) => {
    // `onTrackEnd` turned the engine's own advance off; when the host declines, the player moves on itself.
    const s = stateRef.current;
    if (!s.playlist || index + 1 >= s.playlist.tracks.length) return;
    goTo(index + 1, 0);
    playApi.current();
  }, [goTo]);

  /** A clipped track reached its clip's end: the same path as a natural end (sleep park, autoplay on, or the playlist's end). */
  const finishClip = useCallback((index: number) => {
    const s = stateRef.current;
    if (!s.playlist) return;
    const hasNext = index + 1 < s.playlist.tracks.length;
    if (s.sleepTimer.setting === 'end-of-chapter') { finishSleep(); if (hasNext) goTo(index + 1, 0); return; }
    if (cbs.current.onTrackEnd) {
      // The engine plays on past a clip's end: hold it there while the host decides.
      playRequested.current = false;
      void getEngine().pause();
      if (hostContinues(index)) return;
      if (hasNext) { goTo(index + 1, 0); playApi.current(); return; }
    }
    if (hasNext) { goTo(index + 1, 0); return; }
    playRequested.current = false;
    void getEngine().pause();
    setState((p) => ({ ...p, playing: false }));
    save();
    announceEnd();
  }, [announceEnd, finishSleep, getEngine, goTo, save, hostContinues]);

  handleError.current = (message: string) => {
        const e = getEngine();
        const refresh = cbs.current.onTrackError;
        if (!refresh) return; // No recovery hook: preserve the existing engine behavior.
        const r = recovery.current;
        const surface = (error: string) => {
          r.fail();
          playRequested.current = false;
          void e.pause();
          setState((s) => ({ ...s, playing: false, error }));
        };
        const s = stateRef.current;
        const { index, positionSeconds } = live.current;
        const track = resolvedTracks.current[index] ?? s.playlist?.tracks[index];
        // Nothing to renew: show the error without spending the renewal budget.
        if (!track || !s.playlist) { if (!r.pending) surface(message); return; }
        const decision = r.onError();
        if (decision.kind === 'pending') return; // duplicate errors from the dead source share one renewal
        if (decision.kind === 'surface') { surface(message); return; } // a dead replacement, or the budget is spent
        const ticket = decision.ticket;
        const playlist = s.playlist;
        const wasPlaying = live.current.playing || playRequested.current;
        playRequested.current = wasPlaying;
        void (async () => {
          try {
            const tracks = await refresh({ track, index, positionMs: Math.round(positionSeconds * 1000), message });
            if (!r.isCurrent(ticket)) return;
            if (!tracks?.[index] || tracks[index].blocked) { surface(message); return; }
            const next = tracks[index];
            const resolver = cbs.current.resolveSource;
            const resolved = resolver ? await Promise.all(tracks.map(async (t) => ({ ...t, source: await resolver(t.source) }))) : tracks;
            if (!r.isCurrent(ticket)) return;
            r.replacing(ticket);
            resolvedTracks.current = resolved;
            // Make playlist truth available before synchronous engine events during load.
            stateRef.current = { ...stateRef.current, playlist: { ...playlist, tracks }, error: null };
            setState((p) => ({ ...p, playlist: { ...playlist, tracks }, error: null }));
            // The app re-checked entitlement while renewing. A refusal is the offer, never an error.
            if (isAccessLocked(next)) {
              playRequested.current = false;
              void e.pause();
              setState((p) => ({ ...p, playing: false, blockedIndex: index }));
              cbs.current.onTrackBlocked?.(index);
              askOffer(next, 'locked');
              return;
            }
            // A seek or speed change made while the link was renewed is the place and speed to resume with.
            const rate = live.current.rate;
            const { at, pastCut } = resumePlace(live.current.positionSeconds, previewCut(next));
            await e.load(resolved, index, at);
            if (!r.isCurrent(ticket)) return;
            await e.setRate(rate);
            syncAutoAdvance(next);
            live.current = { ...live.current, index, positionSeconds: at, rate };
            r.renewed(ticket, { key: String(index), positionSeconds: at });
            if (pastCut) { playRequested.current = false; askOffer(next, 'preview-ended'); return; }
            if (wasPlaying && playRequested.current) await e.play();
          } catch (error) {
            if (r.isCurrent(ticket)) surface(error instanceof Error ? error.message : String(error));
          } finally {
            r.settle(ticket);
          }
        })();
  };
  useEffect(() => {
    const e = getEngine();
    const offs = [
      e.on('error', ({ message }) => handleError.current(message)),
      e.on('progress', (p) => {
        recovery.current.progress({ key: String(p.index), positionSeconds: p.positionSeconds }, p.playing);
        live.current = { ...p }; setState((s) => ({ ...s, index: p.index, positionSeconds: p.positionSeconds, durationSeconds: p.durationSeconds, playing: p.playing, rate: p.rate })); gateOps.current.onProgress(p);
        const s = stateRef.current;
        const t = s.playlist?.tracks[p.index];
        if (t?.clip && p.playing && gate.current?.phase !== 'commercial' && previewCut(t) === null) {
          const w = clipWindow(t, p.durationSeconds);
          const key = `${s.playlist!.id}:${p.index}`;
          if (w.clipped && p.positionSeconds >= w.end - 0.05 && clipDone.current !== key) { clipDone.current = key; finishClip(p.index); }
        }
        // Native playback can keep sending progress while the foreground JS tick is suspended.
        checkSleep();
      }),
      e.on('trackChanged', ({ index, automatic }) => {
        const s = stateRef.current;
        const track = s.playlist?.tracks[index];
        if (track?.blocked || isAccessLocked(track)) {
          void e.pause();
          setState((p) => ({ ...p, blockedIndex: index, playing: false }));
          cbs.current.onTrackBlocked?.(index);
          if (track && isAccessLocked(track)) askOffer(track, 'locked');
          return;
        }
        syncAutoAdvance(track);
        live.current = { ...live.current, index, positionSeconds: automatic ? 0 : live.current.positionSeconds };
        if (automatic) {
          clipDone.current = null;
          const from = clipStart(track, 0);
          if (from > 0) { live.current = { ...live.current, positionSeconds: from }; void e.seekTo(from); } // autoplay into a clip starts at it
        }
        setState((p) => ({ ...p, index, blockedIndex: null, positionSeconds: automatic ? 0 : p.positionSeconds }));
        if (s.sleepTimer.setting === 'end-of-chapter' && automatic) finishSleep();
        save();
      }),
      e.on('trackEnded', ({ index }) => {
        const s = stateRef.current;
        if (s.playlist?.tracks[index]?.clip) clipDone.current = `${s.playlist.id}:${index}`; // the file ran out first: the engine's end path applies
        // A preview track's end (a clip that is exactly the free share): the cut, never the next track.
        if (gate.current?.phase === 'commercial') return; // the spot's end is handled on 'ended'; it never uses up a sleep timer
        if (previewCut(s.playlist?.tracks[index]) !== null && gate.current?.phase !== 'offer') { void gateOps.current.endPreview(); return; }
        if (s.sleepTimer.setting === 'end-of-chapter') {
          // the engine will not advance; park on the next track's start, paused
          const next = s.index + 1;
          finishSleep();
          if (s.playlist && next < s.playlist.tracks.length) goTo(next, 0);
          return;
        }
        if (cbs.current.onTrackEnd && !hostContinues(index)) continueInPlaylist(index);
      }),
      e.on('ended', ({ index: endedIndex }) => {
        const s = stateRef.current;
        if (gate.current?.phase === 'commercial') { if (s.playlist?.id.startsWith(COMMERCIAL_PLAYLIST_PREFIX)) void gateOps.current.finishCommercial(); return; }
        if (previewCut(s.playlist?.tracks[live.current.index]) !== null) {
          // The free part ended (the clip ran out at or before the cut): commercial and offer, not the end of the playlist.
          playRequested.current = false;
          setState((p) => ({ ...p, playing: false }));
          if (gate.current?.phase !== 'offer') void gateOps.current.endPreview();
          return;
        }
        if (s.playlist && hostEndedRecently(`${s.playlist.id}:${endedIndex}`)) return; // the host took this end over (`onTrackEnd`)
        playRequested.current = false;
        setState((p) => ({ ...p, playing: false }));
        save();
        announceEnd();
      }),
      e.on('remote', (cmd: RemoteCommand) => {
        switch (cmd.type) {
          case 'play': playApi.current({ resumeFromPlayer: true }); break;
          case 'pause': case 'stop': playRequested.current = false; void e.pause(); save(); break;
          case 'next': if (cbs.current.onSkipNext) skipApi.current.next('remote'); else goTo(live.current.index + 1); break;
          case 'previous': if (cbs.current.onSkipPrevious) skipApi.current.prev('remote'); else goTo(live.current.index - 1); break;
          case 'jumpForward': seekRef.current(live.current.positionSeconds + forwardRef.current); break; // the notification's 30, as the button
          case 'jumpBackward': seekRef.current(live.current.positionSeconds - JUMP_SECONDS); break;
          case 'seek': seekRef.current(cmd.position); break;
          default: break;
        }
      }),
    ];
    return () => { for (const off of offs) off(); };
  }, [finishSleep, finishClip, getEngine, goTo, save, askOffer, syncAutoAdvance, hostContinues, continueInPlaylist, checkSleep]);

  // --- api ------------------------------------------------------------------------------
  const resolveAll = useCallback(async (playlist: Playlist): Promise<Track[]> => {
    const r = cbs.current.resolveSource;
    if (!r) return playlist.tracks;
    return Promise.all(playlist.tracks.map(async (t) => ({ ...t, source: await r(t.source) })));
  }, []);

  const loadInternal = useCallback(async (playlist: Playlist, start?: { trackIndex: number; positionSeconds: number; rate?: number }): Promise<void> => {
    const e = getEngine();
    recovery.current.reset();
    playRequested.current = false;
    try {
      if (consumeForcedSetupFailure()) throw new Error('Forced engine setup failure (test hook).');
      await e.setup();
    } catch (error) {
      throw new EngineSetupError(error instanceof Error ? error.message : String(error));
    }
    const saved = start ?? (await progressStore.load(playlist.id)) ?? { trackIndex: 0, positionSeconds: 0, rate: stateRef.current.rate };
    const index = Math.max(0, Math.min(playlist.tracks.length - 1, saved.trackIndex));
        const at = clipStart(playlist.tracks[index], saved.positionSeconds); // a clipped track starts at its clip
    clipDone.current = null;
    const rate = 'rate' in saved && typeof saved.rate === 'number' ? saved.rate : stateRef.current.rate;
    endedFor.current = null;
    // Playlist truth now, not a render later: a play() right after this load must judge the new recording's access.
    stateRef.current = { ...stateRef.current, playlist, index, positionSeconds: at, loaded: true, blockedIndex: null };
    live.current = { ...live.current, index, positionSeconds: at }; // a save during the load writes the new place
    setState((s) => ({ ...s, playlist, index, positionSeconds: at, durationSeconds: playlist.tracks[index]?.durationSeconds ?? 0, loaded: true, blockedIndex: null, rate, ...(cbs.current.onTrackError ? { error: null } : {}) }));
    const tracks = await resolveAll(playlist);
    resolvedTracks.current = tracks;
    await e.load(tracks, index, at);
    await e.setRate(rate);
    syncAutoAdvance(playlist.tracks[index]);
    if (playlist.tracks[index]?.blocked) { setState((s) => ({ ...s, blockedIndex: index })); cbs.current.onTrackBlocked?.(index); }
  }, [getEngine, progressStore, resolveAll, syncAutoAdvance]);
  /** A host load starts afresh: any gate of the previous recording is gone. A locked start track asks for the offer at once. */
  /**
   * The engine could not be set up: the player shows the recording at its place with a readable error, and keeps the load
   * so Play (or a tap on the error) retries the setup. `announce` false keeps the error back (a restore at launch).
   */
  const holdFailedLoad = useCallback(async (playlist: Playlist, start: PendingLoad['start'] | undefined, announce: boolean) => {
    const saved = start ?? (await progressStore.load(playlist.id).catch(() => null)) ?? { trackIndex: 0, positionSeconds: 0 };
    const index = Math.max(0, Math.min(playlist.tracks.length - 1, saved.trackIndex));
    const at = clipStart(playlist.tracks[index], saved.positionSeconds);
    const rate = 'rate' in saved && typeof saved.rate === 'number' ? saved.rate : stateRef.current.rate;
    pendingLoad.current = { playlist, start: { trackIndex: index, positionSeconds: at, rate } };
    playRequested.current = false;
    live.current = { ...live.current, index, positionSeconds: at, rate, playing: false };
    const next = { playlist, index, positionSeconds: at, durationSeconds: playlist.tracks[index]?.durationSeconds ?? 0, loaded: true, playing: false, blockedIndex: null, rate, error: announce ? AUDIO_START_ERROR : stateRef.current.error ?? null };
    stateRef.current = { ...stateRef.current, ...next };
    setState((s) => ({ ...s, ...next }));
    if (announce) { suppressRetry.current = true; setTimeout(() => { suppressRetry.current = false; }, 0); }
  }, [progressStore]);
  const load = useCallback<PlayerApi['load']>(async (playlist, start) => {
    restoreGen.current += 1; // a host load wins over a restore still in flight
    resetGate();
    await commercialLoading.current?.catch(() => {});
    pendingLoad.current = null;
    if (start) progressStore.begun?.(playlist.id);
    if (stateRef.current.error === AUDIO_START_ERROR) { stateRef.current = { ...stateRef.current, error: null }; setState((s) => ({ ...s, error: null })); }
    try {
      await loadInternal(playlist, start);
    } catch (error) {
      if (!(error instanceof EngineSetupError)) throw error;
      await holdFailedLoad(playlist, start, true);
      return;
    }
    const t = playlist.tracks[Math.max(0, Math.min(playlist.tracks.length - 1, start?.trackIndex ?? live.current.index))];
    // Engines that announce the loaded track have asked already (trackChanged); ask once either way.
    if (t && isAccessLocked(t) && !(gate.current?.phase === 'offer' && gate.current.trackId === t.id)) { setState((s) => ({ ...s, blockedIndex: t.index })); askOffer(t, 'locked'); }
  }, [askOffer, loadInternal, resetGate, progressStore]);

  const retry = useCallback(async (): Promise<boolean> => {
    const p = pendingLoad.current;
    if (!p) return true;
    if (stateRef.current.error === AUDIO_START_ERROR) { stateRef.current = { ...stateRef.current, error: null }; setState((s) => ({ ...s, error: null })); }
    try {
      await loadInternal(p.playlist, p.start);
      if (pendingLoad.current === p) pendingLoad.current = null;
      return true;
    } catch (error) {
      if (!(error instanceof EngineSetupError)) throw error;
      if (pendingLoad.current === p) await holdFailedLoad(p.playlist, p.start, true);
      return false;
    }
  }, [holdFailedLoad, loadInternal]);
  const retryRef = useRef(retry);
  retryRef.current = retry;
  const play = useCallback<PlayerApi['play']>((options) => {
    if (pendingLoad.current) {
      // The engine is not set up yet: a tap retries the setup, then plays. Not the host's own play() right after a failed
      // load: that would hide the error the listener has not seen yet.
      if (suppressRetry.current) return;
      void retryRef.current().then((ok) => { if (ok) playApi.current(options); }, () => {});
      return;
    }
    const s = stateRef.current;
    const i = live.current.index;
    const track = s.playlist?.tracks[i];
    if (track?.blocked) { cbs.current.onTrackBlocked?.(i); return; }
    if (gate.current?.phase !== 'commercial' && track) {
      if (isAccessLocked(track)) { askOffer(track, 'locked'); return; }
      const cut = previewCut(track);
      if (cut !== null && live.current.positionSeconds >= cut - 0.05) { askOffer(track, 'preview-ended'); return; }
      if (gate.current?.phase === 'offer') setGate(null);
      ending.current = false; // before the cut again (a seek back after the offer): the cut applies afresh
      if (!options?.preserveFollow && !/^(?:ec-)?note:/.test(s.playlist!.id)) {
        setPlayIntent(({ playRevision }) => ({ playRevision: playRevision + 1, resumeFromPlayer: !!options?.resumeFromPlayer }));
      }
    }
    playRequested.current = true;
    // An engine whose play() rejects (a link that expired during a long pause) goes through the same renewal.
    getEngine().play().catch((error: unknown) => { if (playRequested.current) handleError.current(error instanceof Error ? error.message : String(error)); });
  }, [askOffer, getEngine, setGate]);
  playApi.current = play;
  const pause = useCallback(() => { playRequested.current = false; void getEngine().pause(); save(); }, [getEngine, save]);
  const toggle = useCallback(() => { if (stateRef.current.playing) pause(); else play({ resumeFromPlayer: true }); }, [pause, play]);
  const seek = useCallback((seconds: number) => {
    const w = clipWindow(stateRef.current.playlist?.tracks[live.current.index], Number.POSITIVE_INFINITY);
    const target = gateOps.current.clamp(Math.min(w.end, Math.max(w.start, seconds))); // a clipped track seeks inside its clip
    if (w.clipped && target < w.end - 0.05) clipDone.current = null;
    // The intended place is the truth a renewal resumes at, even if the seek's range request is what failed.
    live.current = { ...live.current, positionSeconds: target };
    getEngine().seekTo(target).then(save, (error: unknown) => handleError.current(error instanceof Error ? error.message : String(error)));
  }, [getEngine, save]);
  seekRef.current = seek;
  const jump = useCallback((delta: number) => {
    const s = { ...stateRef.current, ...live.current };
    const target = s.positionSeconds + delta;
    const w = clipWindow(s.playlist?.tracks[s.index], s.durationSeconds);
    if (delta > 0 && w.end > 0 && target >= w.end) {
      // past the end: the host's Next when it decides, else the next track (or the end of the playlist)
      if (cbs.current.onSkipNext) { skipApi.current.next('jump'); return; }
      if (s.playlist && s.index + 1 < s.playlist.tracks.length) goTo(s.index + 1, 0);
      else seek(w.end);
      return;
    }
    seek(target);
  }, [goTo, seek]);
  const setRate = useCallback((rate: number) => { void getEngine().setRate(rate); save(); }, [getEngine, save]);
  const cycleRate = useCallback(() => {
    const i = SPEEDS.indexOf(live.current.rate as (typeof SPEEDS)[number]);
    setRate(SPEEDS[(i + 1) % SPEEDS.length]);
  }, [setRate]);
  const skipContext = (source: SkipContext['source']): SkipContext => ({ playlistId: stateRef.current.playlist?.id ?? null, index: live.current.index, positionSeconds: live.current.positionSeconds, source });
  const skipNextFrom = useCallback((source: SkipContext['source']) => {
    // The host decides what plays next (another playlist, a skipped summary), at the end of the playlist too.
    if (cbs.current.onSkipNext) { cbs.current.onSkipNext(skipContext(source)); return; }
    goTo(stateRef.current.index + 1);
  }, [goTo]);
  const skipPrevFrom = useCallback((source: SkipContext['source']) => {
    const s = live.current;
    const start = clipWindow(stateRef.current.playlist?.tracks[s.index], Number.POSITIVE_INFINITY).start;
    if (s.positionSeconds > start + 3) { seek(start); return; } // restart the track (or clip) first, host or not
    if (cbs.current.onSkipPrevious) { cbs.current.onSkipPrevious(skipContext(source)); return; }
    goTo(Math.max(0, s.index - 1));
  }, [goTo, seek]);
  skipApi.current = { next: skipNextFrom, prev: skipPrevFrom };
  const skipNext = useCallback(() => skipNextFrom('control'), [skipNextFrom]);
  const skipPrev = useCallback(() => skipPrevFrom('control'), [skipPrevFrom]);

  const switchPlaylist = useCallback<PlayerApi['switchPlaylist']>(async (next) => {
    const s = { ...stateRef.current, ...live.current };
    const currentId = s.playlist?.tracks[s.index]?.id;
    const sameTrack = currentId ? next.tracks.findIndex((t) => t.id === currentId) : -1;
    const index = sameTrack >= 0 ? sameTrack : Math.min(s.index, next.tracks.length - 1);
    const position = sameTrack >= 0 || next.tracks[index] ? Math.max(0, s.positionSeconds - JUMP_SECONDS) : 0;
    const wasPlaying = s.playing;
    await load(next, { trackIndex: Math.max(0, index), positionSeconds: position });
    if (wasPlaying) play({ preserveFollow: true });
  }, [load, play]);

  const switchVoice = useCallback((id: string) => { cbs.current.onSwitchVoice?.(id); }, []);
  const setExpanded = useCallback((expanded: boolean, panel?: PlayerPanel) => setState((s) => ({ ...s, expanded, openPanel: expanded ? panel ?? null : null })), []);
  const close = useCallback(async () => {
    restoreGen.current += 1;
    pendingLoad.current = null;
    resetGate();
    await commercialLoading.current?.catch(() => {});
    recovery.current.reset();
    playRequested.current = false;
    if (stateRef.current.sleepTimer.setting !== null) setSleepTimer(null);
    save(false);
    void cbs.current.nowPlayingStore?.clear().catch(() => {}); // the listener closed the player: nothing to rebuild
    await getEngine().pause();
    setState({ ...INITIAL, rate: stateRef.current.rate });
  }, [getEngine, save, resetGate, setSleepTimer]);
  const currentTrack = useCallback(() => stateRef.current.playlist?.tracks[stateRef.current.index] ?? null, []);

  // --- preview gating: the cut, the commercial, the offer -------------------------------------
  const currentGatedTrack = () => stateRef.current.playlist?.tracks[live.current.index] ?? null;
  const endPreview = useCallback(async () => {
    const s = stateRef.current;
    const index = live.current.index;
    const track = s.playlist?.tracks[index];
    const cut = previewCut(track);
    if (!s.playlist || !track || cut === null || ending.current) return;
    if (gate.current && gate.current.phase !== 'fading') return;
    ending.current = true;
    stopPreviewFade();
    const e = getEngine();
    playRequested.current = false;
    await e.pause().catch(() => {});
    // Audio and text stop at the same place: a late timer never leaves the position past the cut.
    if (live.current.positionSeconds > cut) await e.seekTo(cut).catch(() => {});
    await e.setVolume(1).catch(() => {});
    live.current = { ...live.current, positionSeconds: Math.min(live.current.positionSeconds, cut), playing: false };
    setState((p) => ({ ...p, playing: false, positionSeconds: Math.min(p.positionSeconds, cut) }));
    save();
    const c = track.access?.commercial ?? null;
    const policy = cbs.current.commercialPolicy;
    if (c && (policy === 'every-preview' || (policy === 'once-per-session' && !commercialUsedThisSession()))) {
      markCommercialPlayed();
      resume.current = { playlist: s.playlist, index, cut, rate: live.current.rate };
      setGate({ phase: 'commercial', reason: 'preview-ended', trackId: track.id, cutSeconds: cut, offerKey: track.access?.offerKey ?? null, commercial: c });
      const gen = gateGen.current;
      skipRequested.current = false;
      let loaded = false;
      // The spot plays at normal speed, whatever the listener's speed for the narration.
      const loading = loadInternal(commercialPlaylist(c), { trackIndex: 0, positionSeconds: 0, rate: 1 }).then(() => { loaded = true; });
      commercialLoading.current = loading;
      try { await loading; } catch { /* handled below: a broken spot never hides the offer */ } finally { if (commercialLoading.current === loading) commercialLoading.current = null; }
      if (gen !== gateGen.current) return; // a host load or close took over while the spot loaded: it stays silent
      if (!loaded || skipRequested.current) { await gateOps.current.finishCommercial(); return; }
      try { playRequested.current = true; await e.play(); } catch { await gateOps.current.finishCommercial(); }
      return;
    }
    ending.current = false;
    askOffer(track, 'preview-ended');
  }, [askOffer, getEngine, loadInternal, save, setGate, stopPreviewFade]);

  /** The commercial ended (or was skipped): the narration is put back at the cut, paused, and the offer is asked for. */
  const finishCommercial = useCallback(async () => {
    const r = resume.current;
    resume.current = null;
    if (!r) { if (gate.current?.phase === 'commercial') setGate(null); return; }
    playRequested.current = false;
    await getEngine().pause().catch(() => {});
    await loadInternal(r.playlist, { trackIndex: r.index, positionSeconds: r.cut, rate: r.rate });
    ending.current = false;
    askOffer(r.playlist.tracks[r.index], 'preview-ended');
  }, [askOffer, getEngine, loadInternal, setGate]);

  const onGateProgress = useCallback((p: { index: number; positionSeconds: number; playing: boolean }) => {
    if (gate.current?.phase === 'commercial') return;
    const track = stateRef.current.playlist?.tracks[p.index];
    const cut = previewCut(track);
    if (cut === null || !p.playing) return;
    if (ending.current) return; // the cut is being made
    if (gate.current?.phase === 'offer') {
      // Playing again after the cut without the player's own Play (a lock-screen or headset command reaching the engine
      // directly): past the cut it is stopped at once and the offer asked for again; from before the cut the gate re-arms.
      if (p.positionSeconds > cut + 0.25) {
        const e = getEngine();
        playRequested.current = false;
        void e.pause().catch(() => {});
        void e.seekTo(cut).catch(() => {});
        askOffer(track!, 'preview-ended');
        return;
      }
      if (p.positionSeconds >= cut - 0.05) return;
      setGate(null);
    }
    if (p.positionSeconds >= cut) { void endPreview(); return; }
    const fadeLen = track?.access?.fadeSeconds ?? 0;
    if (previewFadeTimer.current || fadeLen <= 0 || p.positionSeconds < cut - fadeLen) return;
    const from = p.positionSeconds;
    const fade = previewFade(track, from);
    const started = Date.now();
    setGate({ phase: 'fading', reason: 'preview-ended', trackId: track!.id, cutSeconds: cut, offerKey: track!.access?.offerKey ?? null, commercial: null });
    const e = getEngine();
    const step = () => {
      const done = fadeProgress(fade, started, Date.now(), from, live.current.positionSeconds);
      try { void Promise.resolve(e.setVolume(Math.max(0, 1 - done))).catch(() => {}); } catch { /* volume is cosmetic; the pause stops the audio */ }
      if (done >= 1 || live.current.positionSeconds >= cut) void endPreview();
    };
    previewFadeTimer.current = setInterval(step, FADE_STEP_MS);
  }, [askOffer, endPreview, getEngine, setGate]);

  const clamp = useCallback((seconds: number) => {
    if (gate.current?.phase === 'commercial') return seconds;
    const cut = previewCut(currentGatedTrack());
    return cut === null ? seconds : Math.min(seconds, cut);
  }, []);
  gateOps.current = { onProgress: onGateProgress, endPreview, finishCommercial, clamp };
  useEffect(() => () => stopPreviewFade(), [stopPreviewFade]);

  const skipCommercial = useCallback(() => {
    if (gate.current?.phase !== 'commercial') return;
    if (commercialLoading.current) { skipRequested.current = true; return; } // applied as soon as the spot's load lands
    void finishCommercial();
  }, [finishCommercial]);
  const dismissOffer = useCallback(() => { if (gate.current?.phase === 'offer') setGate(null); }, [setGate]);
  const continueAfterUnlock = useCallback<PlayerApi['continueAfterUnlock']>(async (playlist) => {
    const g = gate.current ?? lastOffer.current;
    const at = g && g.cutSeconds !== null ? { trackIndex: Math.max(0, playlist.tracks.findIndex((t) => t.id === g.trackId)), positionSeconds: g.cutSeconds } : undefined;
    await load(playlist, at);
    play();
  }, [load, play]);
  const onEnded = useCallback<PlayerApi['onEnded']>((listener) => {
    endListeners.current.add(listener);
    return () => { endListeners.current.delete(listener); };
  }, []);

  // --- launch: re-attach to a running audio service, else rebuild from the "now playing" record (Chunk 9b) ----------------
  const discardRecord = useCallback(async () => { await cbs.current.nowPlayingStore?.clear().catch(() => {}); }, []);
  /** Shows the player on a recording the engine already holds (it keeps playing or stays paused, as it was). */
  const adopt = useCallback((playlist: Playlist, at: { index: number; positionSeconds: number; durationSeconds: number; playing: boolean; rate: number }) => {
    resolvedTracks.current = playlist.tracks;
    endedFor.current = null;
    clipDone.current = null;
    playRequested.current = at.playing;
    live.current = { index: at.index, positionSeconds: at.positionSeconds, durationSeconds: at.durationSeconds, rate: at.rate, playing: at.playing };
    const next = { playlist, index: at.index, positionSeconds: at.positionSeconds, durationSeconds: at.durationSeconds, playing: at.playing, rate: at.rate, loaded: true, blockedIndex: null };
    stateRef.current = { ...stateRef.current, ...next };
    setState((s) => ({ ...s, ...next }));
    syncAutoAdvance(playlist.tracks[at.index]);
  }, [syncAutoAdvance]);
  const launchOps = useRef({ adopt, discardRecord, loadInternal, holdFailedLoad, getEngine });
  launchOps.current = { adopt, discardRecord, loadInternal, holdFailedLoad, getEngine };
  useEffect(() => {
    let cancelled = false;
    const gen = restoreGen.current;
    const superseded = () => cancelled || gen !== restoreGen.current;
    const stale = () => superseded() || stateRef.current.loaded;
    void (async () => {
      const ops = launchOps.current;
      const e = ops.getEngine();
      // 1. The audio service may still hold the recording (the activity was recreated, or this provider remounted after a
      //    sign-in): listen to it again and read back its queue and place, never a second, empty player.
      let attached: Awaited<ReturnType<NonNullable<AudioEngine['attach']>>> = null;
      if (e.attach) { try { attached = await e.attach(); } catch { attached = null; } }
      const store = cbs.current.nowPlayingStore;
      const raw = store ? await store.load().catch(() => null) : null;
      const record = parseNowPlaying(raw);
      if (raw && !record) await ops.discardRecord(); // corrupt or partial: never a permanently empty player
      if (stale()) return;
      const host = cbs.current.restore;
      const fetchAgain = async (r: NowPlayingRecord | null) => {
        if (!r || !host) return null;
        try { return await host(r); } catch { return null; }
      };
      if (attached && attached.tracks.length) {
        const fetched = await fetchAgain(record);
        if (stale()) return;
        // The host's fresh copy is used only when it is the queue the service holds (same length, same ids where known).
        const same = fetched && fetched.tracks.length === attached.tracks.length
          && attached.tracks.every((t, i) => t.id.startsWith('native-') || t.id === fetched.tracks[i]?.id) ? fetched : null;
        const playlist: Playlist = same ?? { id: record?.playlistId ?? ATTACHED_PLAYLIST_ID, title: record?.title ?? '', tracks: attached.tracks, finishTrackIndex: null, ...(record?.playlistRef ? { ref: record.playlistRef } : {}) };
        ops.adopt(playlist, attached);
        return;
      }
      // 2. Nothing is playing: rebuild the player from the record, paused at its time (never playing by itself).
      if (!record || !host) return;
      const playlist = await fetchAgain(record);
      if (stale()) return;
      const track = playlist?.tracks[record.trackIndex];
      if (!playlist || !track || track.blocked || isAccessLocked(track)) { await ops.discardRecord(); return; }
      const start = { trackIndex: record.trackIndex, positionSeconds: record.positionSeconds, rate: record.rate };
      try {
        await ops.loadInternal(playlist, start);
      } catch (error) {
        if (superseded()) return;
        if (error instanceof EngineSetupError) { await ops.holdFailedLoad(playlist, start, false); return; } // Play retries
        await ops.discardRecord();
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const currentForUi = state.playlist?.tracks[state.index] ?? null;
  const hostRemaining = state.playlist && remainingLabel
    ? remainingLabel({
      playlist: state.playlist, track: currentForUi, index: state.index, positionSeconds: state.positionSeconds, durationSeconds: state.durationSeconds,
      trackRemainingSeconds: (() => { const d = displayTimes(currentForUi, state.positionSeconds, state.durationSeconds); return Math.max(0, d.duration - d.position); })(),
    })
    : null;
  const ui = useMemo<PlayerUiOptions>(() => ({
    skipBackSeconds: JUMP_SECONDS, skipForwardSeconds, artworkFallbackUrl: artworkFallbackUrl ?? null, remainingLabel: hostRemaining ?? null, notice,
  }), [skipForwardSeconds, artworkFallbackUrl, hostRemaining, notice]);

  const retryAudio = useCallback(() => { void retry().then((ok) => { if (ok) playApi.current({ resumeFromPlayer: true }); }, () => {}); }, [retry]);
  const value = useMemo<PlayerContextValue>(() => ({
    ...state, ...playIntent, voices, ui, controlRevision, markManualControl, load, play, pause, toggle, seek, jump, setRate, cycleRate, skipNext, skipPrev, goTo: chooseTrack, setSleepTimer, switchPlaylist, switchVoice, setExpanded, close, currentTrack,
    skipCommercial, dismissOffer, continueAfterUnlock, onEnded, retry: retryAudio,
  }), [state, playIntent, voices, ui, controlRevision, markManualControl, load, play, pause, toggle, seek, jump, setRate, cycleRate, skipNext, skipPrev, chooseTrack, setSleepTimer, switchPlaylist, switchVoice, setExpanded, close, currentTrack,
    skipCommercial, dismissOffer, continueAfterUnlock, onEnded, retryAudio]);

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const v = useContext(PlayerContext);
  if (!v) throw new Error('usePlayer must be used inside <PlayerProvider>');
  return v;
}

export function usePlayerOptional(): PlayerContextValue | null { return useContext(PlayerContext); }

/**
 * Read-along's clock: the last engine sample of the track that is playing (the reader interpolates between samples).
 * Null outside a PlayerProvider or before anything is loaded. `trackIndex` and `playlistId` let a host pick the
 * timing of the track the clock is measuring.
 */
export function usePlaybackClock(): (PlaybackClock & { trackIndex: number; playlistId: string }) | null {
  const v = useContext(PlayerContext);
  const positionSeconds = v?.positionSeconds ?? 0;
  const playing = !!v?.playing;
  const rate = v?.rate ?? 1;
  const trackIndex = v?.index ?? 0;
  const playlistId = v?.loaded && v.playlist ? v.playlist.id : null;
  const controlRevision = v?.controlRevision;
  const playRevision = v?.playRevision;
  return useMemo(() => (playlistId === null ? null : { positionSeconds, playing, rate, trackIndex, playlistId, controlRevision, playRevision }), [positionSeconds, playing, rate, trackIndex, playlistId, controlRevision, playRevision]);
}
