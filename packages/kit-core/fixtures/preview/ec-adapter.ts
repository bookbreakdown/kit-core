/**
 * Test-only: maps EC's live audio and listening-queue payloads (guest GETs, 2026-12-01) to the kit-core shapes the content
 * API (G4) will emit: `Track.access` (with fade and commercial) and `QueueWork[]`. Kept out of kit-core (no per-app adapters).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseAccess } from '../../src/annotations';
import type { Access, Playlist } from '../../src/types';
import type { QueueEntry, QueueWork } from '../../src/queue';

export const fixture = (rel: string) => JSON.parse(readFileSync(join(__dirname, '..', rel), 'utf8')).data;

interface EcAccess { state: 'full' | 'preview' | 'locked'; free_until_seconds: number | null; fade_seconds: number | null;
  commercial: { audio_url: string; duration: number; label: string; script_key: string } | null; offer: { key: string } | null }
export interface EcAudio { edition_key: string; chapter: number; audio_url: string; duration: number; access?: EcAccess }

/** EC's access block → kit-core `Access` (EC says `full` where the kit says `free`), through the kit's own parser. */
export function ecAccess(a: EcAccess | undefined): Access {
  if (!a) return { state: 'free' };
  return parseAccess({
    state: a.state === 'full' ? 'free' : a.state,
    freeUntilSeconds: a.free_until_seconds,
    fadeSeconds: a.fade_seconds,
    commercial: a.commercial ? { id: a.commercial.script_key, url: a.commercial.audio_url, durationSeconds: a.commercial.duration, label: a.commercial.label } : null,
    offerKey: a.offer?.key ?? null,
  });
}

/** A chapter recording as a one-track playlist carrying the server's access verdict. */
export function ecChapterPlaylist(a: EcAudio, title: string): Playlist {
  const id = `ec:${a.edition_key}:${a.chapter}`;
  return { id, title, finishTrackIndex: 0,
    tracks: [{ id, index: 0, title, source: { kind: 'url', url: a.audio_url }, durationSeconds: a.duration, backMatter: false, access: ecAccess(a.access) }] };
}

interface EcQueueItem { key: string; vol_no: number; title: string; kind: 'summary' | 'book'; status: 'ready' | 'coming_soon';
  edition_key: string | null; first_chapter: number | null; stub_audio_url: string | null; stub_duration: number | null }

/**
 * The catalogue's works in canon order with their summary and book recordings, taken from the server's "summaries only" and
 * "books only" queues (each lists every recording of its kind). The kit's rules then build every mode from these alone.
 */
export function ecQueueWorks(summaries: EcQueueItem[], books: EcQueueItem[]): QueueWork[] {
  const entry = (i: EcQueueItem): QueueEntry => ({ editionId: i.edition_key ? `ed_ec_${i.edition_key}` : null, title: i.title, status: i.status,
    stub: i.stub_audio_url ? { url: i.stub_audio_url, durationSeconds: i.stub_duration ?? 0 } : null });
  const vols = new Map<number, QueueWork>();
  const work = (v: number) => { if (!vols.has(v)) vols.set(v, { workId: `bk_ec_v${v}` }); return vols.get(v)!; };
  for (const i of summaries) work(i.vol_no).summary = entry(i);
  for (const i of books) work(i.vol_no).book = entry(i);
  return [...vols.entries()].sort((a, b) => a[0] - b[0]).map(([, w]) => w);
}

/** The server's own queue for a mode, as `<workId>:<kind>` keys. */
export const ecQueueKeys = (items: EcQueueItem[]) => items.map((i) => `bk_ec_v${i.vol_no}:${i.kind}`);
export type { EcQueueItem };
