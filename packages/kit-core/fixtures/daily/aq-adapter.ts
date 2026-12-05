/**
 * Test-only: maps Learn Aquinas's live `GET /api/aq/today?date=` payload (guest GET, 2026-12-01) to the kit-core `DailyItem`
 * and the devotional to the `BookDocument` the reader opens. Kept out of kit-core (no per-app adapters in the kit).
 *
 * Paths come from the server's block `index`: block i of devotional `advent-03` is `advent-03.<i>`. The devotional's
 * word tokens are `[word, start, end, chapter, block|null, wordIdx|null]`; a token without a block is the spoken heading
 * (block 0), numbered by its order, as EC's chapter headings are.
 */
import { chapterFromBlocks, type BlockSource } from '../../src/anchors';
import { escapeInline } from '../../src/courses';
import { serverAccess } from '../courses/adapter';
import type { BlockRole, BookDocument, DailyItem } from '../../src/types';
import type { WordTiming, WordToken } from '../../src/timing';

export interface AqToday {
  date: string; date_label: string; entry_key: string; eyebrow: string;
  calendar: { season: string; season_label: string; track: string; label: string; occasion: string | null };
  devotional: {
    kind: string; key: string; title: string; heading: string;
    blocks: Array<{ index: number; text: string; role: string }>;
    source: { reference: string; article: { key: string } | null } | null;
    audio: { edition_key: string; audio_url: string; duration: number; tokens: Array<[string, number, number, number, number | null, number | null]>; access?: Parameters<typeof serverAccess>[0] } | null;
  };
}

/** Aquinas devotional roles → kit block roles: the Summa passage is a quote; scripture and reflection are kit roles already. */
const ROLE: Record<string, BlockRole | null> = { scripture: 'scripture', aquinas: 'quote', reflection: 'reflection', prayer: 'prayer', heading: null };

export const devotionalPath = (key: string, index: number) => `${key}.${index}`;

export function aqDevotionalDocument(t: AqToday): BookDocument {
  const d = t.devotional;
  const src: BlockSource[] = d.blocks.map((b) => ({
    markdown: b.role === 'heading' ? `## ${escapeInline(b.text)}` : escapeInline(b.text),
    path: devotionalPath(d.key, b.index),
    role: ROLE[b.role] ?? null,
  }));
  return { title: d.title, finishChapterIndex: 0, revisionId: `aq:devotional:${d.key}`, chapters: [chapterFromBlocks(0, d.title, src)] };
}

export function aqDevotionalTiming(t: AqToday): WordTiming | null {
  const a = t.devotional.audio;
  if (!a) return null;
  const tokens: WordToken[] = [];
  let heading = 0;
  for (const [word, start, end, , block, wordIdx] of a.tokens) {
    if (block === null) tokens.push([word, start, end, devotionalPath(t.devotional.key, 0), heading++]);
    else if (typeof wordIdx === 'number') tokens.push([word, start, end, devotionalPath(t.devotional.key, block), wordIdx]);
  }
  return tokens.length ? { v: 2, granularity: 'word', revisionId: `aq:devotional:${t.devotional.key}`, audioSha256: null, tokens } : null;
}

export function aqDailyItem(t: AqToday): DailyItem {
  const d = t.devotional;
  return {
    date: t.date, key: t.entry_key, title: d.title, dateLabel: t.date_label, eyebrow: t.eyebrow,
    occasion: { key: t.calendar.track, label: t.calendar.label },
    document: { kind: 'devotional', id: d.key, path: null, revisionId: `aq:devotional:${d.key}` },
    audio: d.audio ? { url: d.audio.audio_url, durationSeconds: d.audio.duration, access: serverAccess(d.audio.access), timing: aqDevotionalTiming(t) } : null,
    source: d.source ? { reference: d.source.reference, target: d.source.article ? { workId: null, path: d.source.article.key.replace(/:/g, '.') } : null } : null,
  };
}
