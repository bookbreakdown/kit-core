import { useEffect, useRef, useState } from 'react';
import type { KvLike } from '@libraryofages/auth';
import { findNode, isLeafKind, type ContentTreeAnswer, type TreeNode, type TreeNodeTarget } from '@libraryofages/kit-core';

/**
 * Chunk 10: the places Home offers to continue from, kept on the device per app.
 *  - `${appKey}:navigator:last-place`: the last tree item the user was on (read or heard). Home's hero says
 *    "Continue <displayTitle>" from it, and its Continue row opens it. Kept with its title and target so an item in a part
 *    of the tree that is not loaded yet (an Aquinas article) still shows and opens.
 *  - `${appKey}:listening:extended-place`: the last item played while the "Extended canon only" switch was on. The
 *    "Beyond the 66" card resumes there.
 * One writer each: the navigator provider, from the shared position (`currentId`) and the player clock.
 */
export const lastPlaceKey = (appKey: string) => `${appKey}:navigator:last-place`;
export const extendedPlaceKey = (appKey: string) => `${appKey}:listening:extended-place`;

export interface SavedPlace {
  id: string;
  displayTitle: string;
  kind: TreeNode['kind'];
  target: TreeNodeTarget;
  /** The verse the reader had reached in that chapter ("1:20"), when it was read: Continue opens there. */
  at?: string;
  /** On a website: when the reader came to it, to tell it from a newer place read on another device. */
  savedAt?: number;
}

export function parseSavedPlace(raw: string | null): SavedPlace | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<SavedPlace>;
    if (typeof j.id !== 'string' || !j.id || typeof j.displayTitle !== 'string' || typeof j.kind !== 'string'
      || !isLeafKind(j.kind) || !j.target || typeof j.target.workId !== 'string') return null;
    return { id: j.id, displayTitle: j.displayTitle, kind: j.kind, target: j.target, ...(typeof j.at === 'string' && j.at ? { at: j.at } : {}),
      ...(typeof j.savedAt === 'number' && Number.isFinite(j.savedAt) ? { savedAt: j.savedAt } : {}) };
  } catch {
    return null;
  }
}

export function placeOf(node: TreeNode, at?: string | null): SavedPlace | null {
  if (!isLeafKind(node.kind) || !node.target) return null;
  const verse = at && node.target.path && at.startsWith(`${node.target.path}:`) ? { at } : {};
  return { id: node.id, displayTitle: node.displayTitle, kind: node.kind, target: node.target, ...verse };
}

/** The place as a tree node: the loaded node when the tree has it, else a leaf rebuilt from the saved record. */
export function placeNode(tree: ContentTreeAnswer | null, place: SavedPlace): TreeNode {
  return (tree && findNode(tree, place.id)) ?? { id: place.id, kind: place.kind, title: place.displayTitle, displayTitle: place.displayTitle, target: place.target };
}

export function usePlaceMemory({ appKey, before, kv, tree, currentId, at, audioId, playing, extendedOn, stamp }: {
  /** Null: not known yet whose places these are. `before`: the key a first visit under `appKey` starts from. */
  appKey: string | null; before?: string; kv: KvLike; tree: ContentTreeAnswer | null; currentId: string | null; at?: string | null; audioId: string | null; playing: boolean; extendedOn: boolean;
  /** Keep when each place was reached (`savedAt`): the time, 0 for one that was only looked at. */
  stamp?: number;
}): { place: SavedPlace | null; extendedPlace: SavedPlace | null } {
  const [place, setPlace] = useState<SavedPlace | null>(null);
  const [extendedPlace, setExtendedPlace] = useState<SavedPlace | null>(null);
  const touched = useRef({ place: false, extended: false });
  const owner = useRef(appKey); owner.current = appKey;

  useEffect(() => {
    if (!appKey) return;
    let live = true;
    const read = (key: (app: string) => string) => kv.get(key(appKey)).then((own) => own ?? (before ? kv.get(key(before)) : null)).catch(() => null);
    touched.current = { place: false, extended: false };
    void Promise.all([read(lastPlaceKey), read(extendedPlaceKey)]).then(([a, b]) => {
      if (!live) return;
      // A place reached in this session before the read wins over the stored one.
      if (!touched.current.place) setPlace(parseSavedPlace(a));
      if (!touched.current.extended) setExtendedPlace(parseSavedPlace(b));
    });
    return () => { live = false; };
  }, [appKey, before, kv]);

  const node = tree && currentId ? findNode(tree, currentId) : null;
  const now = node ? placeOf(node, at) : null;
  const nowKey = now ? JSON.stringify(now) : null;
  useEffect(() => {
    if (!appKey || !now || !nowKey) return;
    touched.current.place = true;
    if (stamp === undefined) {
      setPlace((p) => (p && JSON.stringify(p) === nowKey ? p : now));
      void kv.set(lastPlaceKey(appKey), nowKey).catch(() => {});
      return;
    }
    void kv.get(lastPlaceKey(appKey)).catch(() => null).then((raw) => {
      // The same place shown again (the page reloaded) is as old as it was.
      const { savedAt: before = 0, ...kept } = parseSavedPlace(raw) ?? {} as Partial<SavedPlace>;
      const stored = parseSavedPlace(raw);
      // Only looked at: the place they read last stays the one to go on from.
      if (!stamp && stored?.savedAt && JSON.stringify(kept) !== nowKey) { if (owner.current === appKey) setPlace(stored); return; }
      const place = { ...now, savedAt: JSON.stringify(kept) === nowKey ? Math.max(before, stamp) : stamp };
      if (owner.current === appKey) setPlace(place);
      return kv.set(lastPlaceKey(appKey), JSON.stringify(place));
    }).catch(() => {});
  }, [nowKey, appKey, kv, stamp]);
  useEffect(() => {
    const heard = tree && audioId ? findNode(tree, audioId) : null;
    const now = heard && placeOf(heard);
    if (appKey && playing && extendedOn && now) {
      const nowKey = JSON.stringify(now);
      touched.current.extended = true;
      setExtendedPlace((p) => (p && JSON.stringify(p) === nowKey ? p : now));
      void kv.set(extendedPlaceKey(appKey), nowKey).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, audioId, playing, extendedOn, appKey, kv]);

  return { place, extendedPlace };
}
