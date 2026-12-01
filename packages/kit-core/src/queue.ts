/**
 * Listening queues (one-app G3c). Pure playlist builders: which recordings play one after another, across works.
 *
 * A queue is built from the catalogue's works in order, each with its summary recording and its book recording (either may
 * be missing, ready, or coming soon with a short stub announcing it). A rule picks and orders them:
 *   summary-then-book  each work's summary, then the whole book, then on to the next work (EC's default mode)
 *   book-only          the books read aloud, one after another
 *   summary-only       every work's summary, in order
 * The player plays an item's recording (or its stub), and at its genuine end moves to the next item (`nextQueueItem`).
 */
import type { Playlist } from './types';

export type QueueRule = 'summary-then-book' | 'book-only' | 'summary-only';
export const QUEUE_RULES: readonly QueueRule[] = ['summary-then-book', 'book-only', 'summary-only'];
export type QueueKind = 'summary' | 'book';

/** One recording of a work in the queue. */
export interface QueueEntry {
  /** The edition it reads (`ed_`), or null while it is coming soon. */
  editionId: string | null;
  title: string;
  status: 'ready' | 'coming_soon';
  /** Coming soon: a short announcement played in its place. Null: the item is skipped. */
  stub?: { url: string; durationSeconds: number } | null;
}

/** A work in catalogue order, with the recordings the queue can use. */
export interface QueueWork {
  workId: string;
  summary?: QueueEntry | null;
  book?: QueueEntry | null;
}

export interface QueueItem extends QueueEntry {
  /** Stable within a queue: `<workId>:<kind>`. */
  key: string;
  workId: string;
  kind: QueueKind;
}

const pickFor: Record<QueueRule, QueueKind[]> = {
  'summary-then-book': ['summary', 'book'],
  'book-only': ['book'],
  'summary-only': ['summary'],
};

/** The queue a rule builds from the works, in their order. A work with no recording of a kind contributes nothing for it. */
export function buildQueue(rule: QueueRule, works: QueueWork[]): QueueItem[] {
  const kinds = pickFor[rule];
  if (!kinds) throw new Error(`Unknown queue rule: ${String(rule)}`);
  const out: QueueItem[] = [];
  for (const w of works) {
    for (const kind of kinds) {
      const e = w[kind];
      if (!e) continue;
      out.push({ key: `${w.workId}:${kind}`, workId: w.workId, kind, editionId: e.editionId, title: e.title, status: e.status, stub: e.stub ?? null });
    }
  }
  return out;
}

/** Whether an item can sound: a ready recording, or a coming-soon stub. Anything else is passed over. */
export function playableQueueItem(item: QueueItem): boolean {
  return (item.status === 'ready' && !!item.editionId) || (item.status === 'coming_soon' && !!item.stub?.url);
}

/** The next item that can sound after `key` (from the start when `key` is null), or null at the end of the queue. */
export function nextQueueItem(items: QueueItem[], key: string | null): QueueItem | null {
  const from = key === null ? -1 : items.findIndex((i) => i.key === key);
  if (key !== null && from < 0) return null;
  for (let i = from + 1; i < items.length; i++) if (playableQueueItem(items[i])) return items[i];
  return null;
}

/** Playlist ids of queue stubs: `queue-stub:<key>`. */
export const QUEUE_STUB_PREFIX = 'queue-stub:';

/** A coming-soon item's stub as a one-track playlist (null when it has none). */
export function stubPlaylist(item: QueueItem): Playlist | null {
  if (item.status !== 'coming_soon' || !item.stub?.url) return null;
  const id = `${QUEUE_STUB_PREFIX}${item.key}`;
  return { id, title: item.title, finishTrackIndex: null,
    tracks: [{ id, index: 0, title: item.title, source: { kind: 'url', url: item.stub.url }, durationSeconds: item.stub.durationSeconds, backMatter: false }] };
}
