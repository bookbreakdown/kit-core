import { useCallback, useEffect, useRef, useState } from 'react';
import type { PositionStore, ReadingPosition } from '@libraryofages/kit-core';

const SAVE_DEBOUNCE_MS = 2000;

/**
 * Restores the saved position once, then records every change: debounced two seconds,
 * flushed immediately on unmount. `restored` is undefined until the store has answered.
 * With `saveOnOpen` false nothing is saved until `markMoved`: the page a book opened on is not a place the reader
 * chose, and saved as the newest record it would replace the account's place when the sync answers late (RDR-1).
 */
export function usePosition(bookId: string, store: PositionStore, onChange?: (p: ReadingPosition) => void, onError?: (error:unknown)=>void, saveOnOpen = true) {
  const [restored, setRestored] = useState<ReadingPosition | null | undefined>(undefined);
  const pending = useRef<ReadingPosition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<ReadingPosition | null>(null);
  const moved = useRef(false);
  const onErrorRef=useRef(onError);onErrorRef.current=onError;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    let alive = true;
    setRestored(undefined);
    store.load(bookId).then((p) => { if (alive) setRestored(p ?? null); }).catch(() => { if (alive) setRestored(null); });
    return () => { alive = false; };
  }, [bookId, store]);

  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    void store.save(bookId, p).catch(error=>onErrorRef.current?.(error));
  }, [bookId, store]);

  const keep = useCallback((p: ReadingPosition) => {
    pending.current = p;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DEBOUNCE_MS);
  }, [flush]);

  const record = useCallback((p: ReadingPosition) => {
    latest.current = p;
    if (saveOnOpen || moved.current) keep(p);
    onChangeRef.current?.(p);
  }, [keep, saveOnOpen]);

  const markMoved = useCallback(() => {
    if (moved.current) return;
    moved.current = true;
    if (!saveOnOpen && latest.current) keep(latest.current);
  }, [keep, saveOnOpen]);

  // Another book starts unmoved. Another store for the same book (a sign-in while reading) does not.
  useEffect(() => { moved.current = false; latest.current = null; }, [bookId]);

  useEffect(() => () => { flush(); }, [flush]);

  return { restored, record, flush, moved, markMoved };
}
