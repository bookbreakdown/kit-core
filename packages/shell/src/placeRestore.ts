import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { KvLike } from '@libraryofages/auth';
import type { Playlist } from '@libraryofages/kit-core';
import type { NowPlayingRecord } from '@libraryofages/player';
import type { VerticalConfig, ShellTab } from './config';
import { isNativeDocumentKind, type ContentClient, type Offers } from './content';
import { parseRoute, type Arrival, type Route, type RouteHistory } from './route';

/**
 * Continuous Bible navigation, Chunk 9b: coming back finds you where you were. On a phone the route lives in memory, so
 * a fresh start of the JavaScript app (Android reclaiming a backgrounded process, or recreating the activity) used to
 * open Home with no player. The shell now keeps the screen (route, with the reader's `?at=` place) and the player keeps
 * its "now playing" record, both in the device store, and both are put back at launch.
 */

/** The device-store keys, one per app. */
export const routeStorageKey = (appKey: string) => `${appKey}:shell:last-route`;
export const nowPlayingStorageKey = (appKey: string) => `${appKey}:player:now-playing`;

/** Which builds restore their place: the native consumer apps (Ethiopian Bible, Aquinas). Others behave as before. */
export function restoresPlace(config: VerticalConfig, platform: 'web' | 'android' | 'ios'): boolean {
  return platform !== 'web' && !!config.consumer?.nativeHome;
}

/** Routes never written to the device: sign-in links carry one-time tokens. */
const unsaved = (route: Route) => route.name === 'magicLink' || route.name === 'setupPassword';

/** The saved path when it still parses to one of the shell's routes; null for anything else (then discarded). */
export function parseSavedRoute(raw: string | null, tabs: readonly ShellTab[]): { path: string; route: Route; savedAt: number } | null {
  if (!raw) return null;
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return null; }
  const path = j && typeof j === 'object' ? (j as { path?: unknown }).path : null;
  if (typeof path !== 'string' || !path.startsWith('/')) return null;
  const route = parseRoute(path, tabs);
  const savedAt = (j as { savedAt?: unknown }).savedAt;
  return route && !unsaved(route) ? { path, route, savedAt: typeof savedAt === 'number' && Number.isFinite(savedAt) ? savedAt : 0 } : null;
}

/**
 * A launch link that should open its own screen. The media notification's tap (`trackplayer://notification.click`) is not
 * one: it means "bring the app back", so the saved place is restored.
 */
export function isDeepLink(url: string | null | undefined, tabs: readonly ShellTab[]): boolean {
  if (!url || /^trackplayer:/i.test(url)) return false;
  return parseRoute(url, tabs) !== null;
}

/**
 * Keeps the current route in the device store (every route change, and when the app leaves the foreground) and puts it
 * back at launch, unless the launch carries a deep link (the link wins) or the screen already moved. A saved route that no
 * longer parses is discarded (never a dead screen). A non-tab route is pushed over the first tab, so Back goes Home.
 * `savedAt` is when the reader came to the screen: staying on it, or a restart on it, does not make it newer than a place
 * saved on another device since (RDR-1).
 */
export function useRoutePersistence({ enabled, history, tabs, kv, appKey, launchUrl, onRestore, isStill }: {
  enabled: boolean; history: RouteHistory; tabs: readonly ShellTab[]; kv: KvLike; appKey: string;
  launchUrl?: () => Promise<string | null>;
  /** Called just before the saved path goes back into the history. */
  onRestore?(path: string, arrival: Arrival): void;
  /** True while the path changes without the reader moving (the same page reporting another first verse). */
  isStill?(): boolean;
}): void {
  const latest = useRef({ tabs, launchUrl, onRestore, isStill });
  latest.current = { tabs, launchUrl, onRestore, isStill };
  useEffect(() => {
    if (!enabled) return;
    const key = routeStorageKey(appKey);
    const initial = history.current();
    let decided = false;
    let moved = false;
    let cancelled = false;
    let kept: { path: string; savedAt: number } | null = null;
    const persist = () => {
      if (!decided) { moved = true; return; }
      const path = history.current();
      const route = parseRoute(path, latest.current.tabs);
      if (!route || unsaved(route)) return;
      if (kept?.path !== path) kept = { path, savedAt: kept && latest.current.isStill?.() ? kept.savedAt : Date.now() };
      void kv.set(key, JSON.stringify({ v: 1, ...kept })).catch(() => {});
    };
    const unsubscribe = history.subscribe(persist);
    const app = AppState.addEventListener('change', (next) => { if (next !== 'active') persist(); });
    void (async () => {
      const read = latest.current.launchUrl;
      const [raw, link] = await Promise.all([
        kv.get(key).catch(() => null),
        read ? read().catch(() => null) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      const tabsNow = latest.current.tabs;
      const saved = parseSavedRoute(raw, tabsNow);
      if (raw && !saved) await kv.del(key).catch(() => {});
      if (cancelled) return;
      const atStart = !moved && history.current() === initial && (initial === '/' || initial === '');
      if (saved && atStart && !isDeepLink(link, tabsNow) && saved.path !== initial) {
        decided = true; // the restore itself is the first route written back
        kept = { path: saved.path, savedAt: saved.savedAt };
        latest.current.onRestore?.(saved.path, { from: 'restored', at: saved.savedAt });
        if (saved.route.name === 'tab') history.replace(saved.path); else history.push(saved.path);
        return;
      }
      decided = true;
      persist();
    })();
    return () => { cancelled = true; unsubscribe(); app.remove(); };
  }, [enabled, history, kv, appKey]);
}

/** Waits until the account is known (the restored recording is fetched with the right entitlement). */
export function useAuthSettled(status: 'restoring' | 'signed-out' | 'signed-in'): () => Promise<void> {
  const waiters = useRef<Array<() => void>>([]);
  const settled = useRef(status !== 'restoring');
  settled.current = status !== 'restoring';
  useEffect(() => {
    if (status === 'restoring') return;
    const list = waiters.current;
    waiters.current = [];
    list.forEach((w) => w());
  }, [status]);
  return useRef(() => (settled.current ? Promise.resolve() : new Promise<void>((resolve) => { waiters.current.push(resolve); }))).current;
}

/**
 * The player's `restore`: fetch the record's playlist again through the content client, from `Playlist.ref` (an edition:
 * `{ kind: 'edition', workId, editionId, unit? }`; a document: `{ kind: 'document', docKind, id }`). Null when the ref is
 * unknown or the recording has no tracks; the player then discards the record.
 */
export function shellPlaylistRestore(deps: {
  content(): ContentClient; rememberOffers(offers: Offers): void; ready(): Promise<void>;
}): (record: NowPlayingRecord) => Promise<Playlist | null> {
  return async (record) => {
    const ref = record.playlistRef;
    if (!ref) return null;
    await deps.ready();
    const content = deps.content();
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
    let answer;
    if (ref.kind === 'edition' && str(ref.workId) && str(ref.editionId)) {
      answer = await content.audio(ref.workId as string, ref.editionId as string, str(ref.unit));
    } else if (ref.kind === 'document' && str(ref.docKind) && str(ref.id) && isNativeDocumentKind(ref.docKind as string)) {
      answer = await content.audioRef(ref.docKind as Parameters<ContentClient['audioRef']>[0], ref.id as string);
    } else return null;
    deps.rememberOffers(answer.offers);
    return answer.playlist.tracks.length ? { ...answer.playlist, ref: { ...answer.playlist.ref, ...(typeof ref.nodeId === 'string' ? { nodeId: ref.nodeId } : {}) } } : null;
  };
}
