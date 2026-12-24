import { useCallback, useEffect, useState } from 'react';
import { useAuth, type KvLike } from '@libraryofages/auth';
import type { ProgressSync } from '@libraryofages/kit-core';
import { useShell } from './context';

/**
 * "Add to Library" on a book, as the website's older reader has it: a saved book is a record of the account (kit-core
 * `ProgressSync.library`), so a guest signs in first and the book is saved when they have.
 */
const PENDING = 'library:pending';
/** A guest who gave up on signing in did not ask to save the book for whoever signs in here days later. */
const PENDING_MS = 60 * 60 * 1000;

type Asked = { workId: string; at: number };
const asked = (raw: string | null): Asked[] => { try { const list = JSON.parse(raw ?? '[]'); return Array.isArray(list) ? list : []; } catch { return []; } };

/** Once the account's places are here, save the book a guest asked for (mounted once, by the shell). */
export function usePendingLibrary(sync: ProgressSync | null, kv: KvLike) {
  useEffect(() => {
    if (!sync) return;
    void (async () => {
      const raw = await kv.get(PENDING);
      if (!raw) return;
      await kv.del(PENDING);
      for (const { workId, at } of asked(raw)) if (Date.now() - at < PENDING_MS) await sync.addToLibrary(workId);
    })().catch(() => {});
  }, [sync, kv]);
}

/** The button's state for one book; null when this account cannot keep a library now. */
export function useLibrary(workId: string | null): { saved: boolean; press(): void } | null {
  const s = useShell();
  const auth = useAuth();
  const sync = s.progressSync;
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setSaved(false);
    if (!sync || !workId) return;
    let live = true;
    const read = () => { void sync.library().then((works) => { if (live) setSaved(works.includes(workId)); }, () => {}); };
    read();
    const stop = sync.subscribe((changed) => { if (changed.some((r) => r.kind === 'library')) read(); });
    return () => { live = false; stop(); };
  }, [sync, workId]);
  const guest = auth.status === 'signed-out';
  const press = useCallback(() => {
    if (!workId || saved) return;
    if (sync) { setSaved(true); void sync.addToLibrary(workId).catch(() => setSaved(false)); return; }
    const add = async () => {
      const others = asked(await s.kv.get(PENDING)).filter((b) => b.workId !== workId);
      await s.kv.set(PENDING, JSON.stringify([...others, { workId, at: Date.now() }]));
    };
    void add().catch(() => {}).then(() => {
      s.webReader?.returnHere?.();
      s.navigate({ name: 'tab', tab: 'account' });
    });
  }, [workId, saved, sync, s]);
  return workId && s.config.features.progressSync && (sync || (guest && s.accountSync)) && s.tabs.includes('account') ? { saved, press } : null;
}
