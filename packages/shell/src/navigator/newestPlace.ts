import { useEffect, useMemo, useState } from 'react';
import { findNode, indexTree, type ContentTreeAnswer, type SyncRecord, type TreeNode } from '@libraryofages/kit-core';
import { useShell } from '../context';
import type { Route } from '../route';
import { useNavigator } from './NavigatorProvider';
import { placeNode } from './placeMemory';
import { routeForNode } from './routes';

/** The tree item a saved reading place is in. The key is the work, or `work:edition` / `work:unit` for a text with its own place. */
function nodeForRecord(tree: ContentTreeAnswer, { key, value }: SyncRecord<'reading'>): TreeNode | { pending: string } | null {
  const [workId, part] = key.split(':');
  const leaves = indexTree(tree).leaves.filter((l) => !l.refId && l.target?.workId === workId);
  const own = part ? leaves.filter((l) => l.target?.editionId === part) : leaves.filter((l) => l.kind === 'chapter');
  const chapter = own.find((l) => l.target?.chapterIndex === value?.chapterIndex);
  if (chapter || !part) return chapter ?? null;
  const unit = findNode(tree, part);
  if (unit) return unit.target?.workId === workId ? unit : null;
  // An article of a question whose articles have not been fetched yet.
  const parent = findNode(tree, part.slice(0, part.lastIndexOf('.')));
  return parent?.kind === 'question' && !parent.children ? { pending: parent.id } : null;
}

/**
 * On a website: where the reader read last, on this browser or, by the account's saved places, on another device. The newest
 * one is named and opened. The route carries when this browser's place was reached, so a newer one the account answers with
 * afterwards still wins in the reader.
 */
export function useNewestPlace(): { node: TreeNode; route: Extract<Route, { name: 'read' }>; choose?(): void } | null {
  const { progressSync, positionStore } = useShell();
  const nav = useNavigator();
  const tree = nav?.tree ?? null;
  const here = nav?.place ?? null;
  const node = here ? placeNode(tree, here) : null;
  const target = node && routeForNode(node);
  const work = target?.name === 'read' ? (target.unit ? `${target.workId}:${target.unit}` : target.workId) : null;
  const [records, setRecords] = useState<SyncRecord<'reading'>[] | null>(null);
  // Signed out nothing is saved but this browser's own place.
  const [guest, setGuest] = useState<{ work: string | null; chapterIndex: number | null } | null>(null);
  useEffect(() => {
    setRecords(null);
    if (!progressSync) return;
    let live = true;
    const read = () => { void progressSync.list('reading').then((all) => { if (live) setRecords(all.filter((r) => r.value).sort((a, b) => b.updatedAt - a.updatedAt)); }, () => { if (live) setRecords([]); }); };
    read();
    const stop = progressSync.subscribe(read);
    return () => { live = false; stop(); };
  }, [progressSync]);
  useEffect(() => {
    if (progressSync) return;
    let live = true;
    void (work ? positionStore.load(work).catch(() => null) : Promise.resolve(null)).then((p) => { if (live) setGuest({ work, chapterIndex: p?.chapterIndex ?? null }); });
    return () => { live = false; };
  }, [progressSync, positionStore, work]);

  const found = useMemo(() => {
    if (!tree || !records) return null;
    for (const r of records) {
      if (r.updatedAt < (here?.savedAt ?? 0)) return null;
      const at = nodeForRecord(tree, r);
      if (at) return { at, key: r.key };
    }
    return null;
  }, [tree, records, here?.savedAt]);
  const elsewhere = found?.at ?? null;
  const pending = elsewhere && 'pending' in elsewhere ? elsewhere.pending : null;
  const loadNode = nav?.loadNode;
  useEffect(() => { if (pending) void loadNode?.(pending).catch(() => {}); }, [pending, loadNode]);

  if (progressSync ? !records : guest?.work !== work) return null;
  if (elsewhere && !('pending' in elsewhere)) {
    // Its own saved place opens it at the verse.
    const route = routeForNode(elsewhere);
    if (route?.name === 'read') return { node: elsewhere, route: { ...route, at: null }, choose: () => progressSync?.placeSeen(found!.key) };
  }
  if (!node || target?.name !== 'read') return null;
  if (!progressSync) return { node, route: guest?.chapterIndex === node.target?.chapterIndex ? { ...target, at: null } : target };
  const at = here?.at ?? target.at;
  return { node, route: at ? { ...target, at, arrival: { from: 'restored', at: here?.savedAt ?? 0 } } : target };
}
