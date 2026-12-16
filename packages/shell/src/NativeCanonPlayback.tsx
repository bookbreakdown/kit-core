import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '@libraryofages/auth';
import { nextQueueItem, type QueueItem } from '@libraryofages/kit-core';
import { usePlayer } from '@libraryofages/player';
import { useShell } from './context';
import { filterAutomaticSummaryItems, useNativeListeningPreferences } from './NativeListeningPreferences';

type CanonTarget = { workId: string; editionId?: string };
type StartOptions = { manualEdition?: boolean; follow?: boolean };

interface CanonPlayback {
  current: QueueItem | null;
  ended: boolean;
  error: string | null;
  loading: boolean;
  start(target?: CanonTarget, options?: StartOptions): Promise<QueueItem | null>;
}

const CanonPlaybackContext = createContext<CanonPlayback | null>(null);

export function useNativeCanonPlayback(): CanonPlayback | null {
  return useContext(CanonPlaybackContext);
}

export function NativeCanonPlaybackProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return enabled ? <CanonPlayback>{children}</CanonPlayback> : <>{children}</>;
}

function CanonPlayback({ children }: { children: ReactNode }) {
  const shell = useShell();
  const player = usePlayer();
  const preferences = useNativeListeningPreferences();
  const latest = useRef({ shell, player, preferences });
  latest.current = { shell, player, preferences };
  const owned = useRef<{ item: QueueItem; playlistId: string; follow: boolean } | null>(null);
  const plan = useRef<QueueItem[]>([]);
  const pending = useRef(false);
  const mounted = useRef(true);
  const [current, setCurrent] = useState<QueueItem | null>(null);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const loadCandidates = useCallback(async (items: QueueItem[], follow: boolean, advanceFrom?: NonNullable<typeof owned.current>) => {
    const origin = latest.current.shell;
    const playlistId = latest.current.player.playlist?.id;
    const valid = () => mounted.current && latest.current.shell.content === origin.content
      && (!advanceFrom || latest.current.player.playlist?.id === playlistId);

    for (const item of items) {
      if (!item.editionId || !valid()) return null;
      // Recheck the live preference when an advance's previous candidate took time to resolve.
      if (advanceFrom && item.kind === 'summary' && latest.current.preferences?.skipSummaries) continue;
      const recording = await origin.content.audio(item.workId, item.editionId).catch((failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 404) return null;
        throw failure;
      });
      if (!valid()) return null;
      if (advanceFrom && item.kind === 'summary' && latest.current.preferences?.skipSummaries) continue;
      if (!recording) continue;
      origin.rememberOffers(recording.offers);
      const first = recording.playlist.tracks[0];
      if (first?.blocked || first?.access?.state === 'locked' || !first) {
        const offer = first?.access?.offerKey ?? Object.keys(recording.offers)[0];
        if (offer) {
          origin.showOffer(offer);
          return null;
        }
        continue;
      }

      if (latest.current.player.playing) latest.current.player.pause();
      await latest.current.player.load(recording.playlist, advanceFrom ? { trackIndex: 0, positionSeconds: 0 } : undefined);
      if (!mounted.current || latest.current.shell.content !== origin.content) return null;
      owned.current = { item, playlistId: recording.playlist.id, follow };
      setCurrent(item);
      setEnded(false);
      latest.current.player.play({ preserveFollow: !!advanceFrom });
      const route = latest.current.shell.route;
      const stillReadingPrevious = advanceFrom && route.name === 'read' && route.workId === advanceFrom.item.workId
        && route.editionId === advanceFrom.item.editionId;
      const alreadyReadingChoice = route.name === 'read' && route.workId === item.workId && route.editionId === item.editionId;
      if (follow && !alreadyReadingChoice && (!advanceFrom || stillReadingPrevious)) {
        latest.current.shell.navigate({ name: 'read', workId: item.workId, editionId: item.editionId, at: null },
          advanceFrom ? { replace: true } : undefined);
      }
      return item;
    }

    if (!valid()) return null;
    if (advanceFrom) {
      owned.current = null;
      setEnded(true);
    } else {
      setError('No recording is available for this selection.');
    }
    return null;
  }, []);

  const start = useCallback(async (target?: CanonTarget, { manualEdition = false, follow = false }: StartOptions = {}) => {
    const { shell: origin, preferences: settings } = latest.current;
    if (pending.current) return null;
    if (!manualEdition && settings && !settings.loaded && !settings.error) return null;
    pending.current = true;
    setLoading(true);
    setError(null);
    try {
      const items = await origin.content.listeningPlan();
      if (!mounted.current || latest.current.shell.content !== origin.content) return null;
      plan.current = items;
      const scope = target ? items.filter((item) => item.workId === target.workId) : items;
      const exact = target?.editionId ? scope.find((item) => item.editionId === target.editionId) : undefined;
      const kind = exact?.kind ?? (target?.editionId?.endsWith('-summary') ? 'summary' : 'book');
      const candidates: QueueItem[] = manualEdition && target?.editionId
        ? [exact ?? { key: `${target.workId}:${kind}`, workId: target.workId, editionId: target.editionId,
          kind, status: 'ready', title: scope[0]?.title ?? '' }]
        : filterAutomaticSummaryItems(scope, latest.current.preferences?.skipSummaries ?? false);
      return await loadCandidates(candidates, follow);
    } catch {
      if (mounted.current) setError('Could not load this recording. Try again.');
      return null;
    } finally {
      pending.current = false;
      if (mounted.current) setLoading(false);
    }
  }, [loadCandidates]);

  useEffect(() => player.onEnded((id) => {
    const previous = owned.current;
    if (!previous || id !== previous.playlistId || pending.current) return;
    const remaining: QueueItem[] = [];
    for (let next = nextQueueItem(plan.current, previous.item.key); next; next = nextQueueItem(plan.current, next.key)) {
      remaining.push(next);
    }
    pending.current = true;
    setLoading(true);
    setError(null);
    void loadCandidates(remaining, previous.follow, previous).catch(() => {
      if (mounted.current) setError('Could not load the next recording.');
    }).finally(() => {
      pending.current = false;
      if (mounted.current) setLoading(false);
    });
  }), [player.onEnded, loadCandidates]);

  const preparingPreferences = preferences && !preferences.loaded && !preferences.error;
  return <CanonPlaybackContext.Provider value={{ current: current && player.playlist?.id === owned.current?.playlistId ? current : null,
    ended, error, loading: loading || !!preparingPreferences, start }}>{children}</CanonPlaybackContext.Provider>;
}
