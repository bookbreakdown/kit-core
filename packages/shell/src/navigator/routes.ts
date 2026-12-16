import { findNode, indexTree, type ContentTreeAnswer, type TreeNode } from '@libraryofages/kit-core';
import type { Route } from '../route';

/**
 * Between the content tree and the shell's routes. A tree leaf opens in the existing reader routes: an Ethiopian Bible item
 * at its edition document and anchor (`target.path`: "6", "3:24"; a summary opens at its start); an Aquinas article as
 * the work with `unit` = the article's path ("I.2.3", spec Deviations). And back: the open reader route names the node the
 * menu opens at.
 */
export function routeForNode(node: TreeNode): Route | null {
  const t = node.target;
  if (!t || !t.editionId) return null;
  if (t.unit) return { name: 'read', workId: t.workId, editionId: t.editionId, at: null, unit: t.path ?? t.unit };
  return { name: 'read', workId: t.workId, editionId: t.editionId, at: t.path ?? null };
}

const byEditionCache = new WeakMap<object, Map<string, TreeNode[]>>();
function leavesByEdition(tree: ContentTreeAnswer): Map<string, TreeNode[]> {
  const hit = byEditionCache.get(tree);
  if (hit) return hit;
  const map = new Map<string, TreeNode[]>();
  for (const leaf of indexTree(tree).leaves) {
    const ed = leaf.target?.editionId;
    if (!ed) continue;
    const list = map.get(ed) ?? [];
    list.push(leaf);
    map.set(ed, list);
  }
  byEditionCache.set(tree, map);
  return map;
}

/** The tree node a reader route shows, or null when the route is not a tree item. */
export function nodeForRoute(tree: ContentTreeAnswer, route: Route): string | null {
  if (route.name !== 'read') return null;
  if (route.unit) {
    const unit = findNode(tree, route.unit);
    // A direct Summa link can arrive before its question's children. Never
    // substitute an unrelated article just because the edition matches.
    if (unit) return unit.id;
    if (tree.vertical === 'aquinas') return null;
  }
  const leaves = (leavesByEdition(tree).get(route.editionId) ?? []).filter((l) => l.target?.workId === route.workId);
  if (!leaves.length) return null;
  const at = route.at;
  if (at) {
    const exact = leaves.find((l) => l.kind === 'chapter' && l.target?.path === at);
    if (exact) return exact.id;
    const chapter = at.split(':')[0];
    const inChapter = leaves.find((l) => l.kind === 'chapter' && l.target?.path === chapter);
    if (inChapter) return inChapter.id;
  }
  return (leaves.find((l) => l.kind === 'chapter' || l.kind === 'summary' || l.kind === 'article') ?? leaves[0]).id;
}

/** The tree node the player is on: the one leaf whose edition is the playlist and whose track is the current one. */
export function nodeForPlayback(tree: ContentTreeAnswer, playlistId: string, trackIndex: number): string | null {
  const leaves = (leavesByEdition(tree).get(playlistId) ?? []).filter((l) => l.kind !== 'extract' && l.target?.trackIndex === trackIndex);
  // Several leaves on one track index (the Summa's per-question playlists) cannot be told apart from the clock alone.
  return leaves.length === 1 ? leaves[0].id : null;
}
