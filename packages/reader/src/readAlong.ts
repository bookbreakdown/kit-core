import MarkdownIt from 'markdown-it';
import type { BookDocument } from '@libraryofages/kit-core';
import { tokenAt, type TimingToken } from './bookSync';

/**
 * Read-along: the narration's paragraph cues placed on the reader's own blocks.
 *
 * A cue is `[start_s, end_s, key]` for one narrated paragraph, from the host's alignment file. The key is
 * `paragraphKey()` of that paragraph's Markdown source; the server computes it with the same rule
 * (App\Services\ReadAlong\ParagraphKey). Matching is an exact key lookup, never a text search, so a
 * paragraph the reader splits differently simply does not follow (the previous one stays highlighted).
 *
 * Resolved cues reuse the Bible app's Book Sync token shape and its binary search (`tokenAt`):
 * `[key, start, end, chapterIndex, block, null]`, where `block` is the index of the top-level element
 * in the chapter's rendered HTML (`#column > *`).
 */
export type AlignmentCue = [number, number, string];
export type ReadAlongToken = TimingToken;
export interface FollowTarget { chapterIndex: number; block: number; /** 0..1 through the block, for blocks spanning pages. */ frac: number }

/** Whitespace-collapsed text, FNV-1a 32 over Unicode code points; `<code points>:<hex8>`. */
export function paragraphKey(source: string): string {
  const text = source.replace(/\s+/g, ' ').trim();
  let h = 0x811c9dc5;
  let n = 0;
  for (const ch of text) {
    h = Math.imul(h ^ (ch.codePointAt(0) as number), 0x01000193) >>> 0;
    n++;
  }
  return `${n}:${h.toString(16).padStart(8, '0')}`;
}

const md = new MarkdownIt({ html: false, linkify: false, typographer: false });

/** Keys of a chapter's top-level blocks, in the order `renderChapterHtml` emits their elements. */
export function chapterBlockKeys(markdown: string): string[] {
  const src = markdown || '';
  const lines = src.split('\n');
  const keys: string[] = [];
  for (const t of md.parse(src, {})) {
    if (t.level !== 0 || t.nesting === -1) continue;
    keys.push(t.map ? paragraphKey(lines.slice(t.map[0], t.map[1]).join('\n')) : '');
  }
  return keys;
}

/**
 * Cues (in narration order, possibly several audio chapters) → tokens on the reader document.
 * A key that occurs more than once (scene breaks, repeated refrains) takes its first occurrence at or
 * after the previous match, so the follow never jumps backwards to an earlier duplicate.
 */
export function resolveCues(doc: BookDocument, cues: AlignmentCue[], blockKeys?: string[][]): ReadAlongToken[] {
  const perChapter = blockKeys ?? doc.chapters.map((c) => chapterBlockKeys(c.markdown));
  const where = new Map<string, Array<[number, number]>>();
  perChapter.forEach((keys, ci) => keys.forEach((k, bi) => {
    if (!k) return;
    const list = where.get(k);
    if (list) list.push([ci, bi]); else where.set(k, [[ci, bi]]);
  }));
  const after = (a: [number, number], b: [number, number]) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
  const valid = cues.filter((c) => Array.isArray(c) && c.length >= 3 && typeof c[2] === 'string'
    && Number.isFinite(c[0]) && Number.isFinite(c[1]) && c[1] >= c[0]);
  // A key found once in the book is an anchor; duplicates are placed relative to the anchors around them.
  const unique = valid.map((c) => { const l = where.get(c[2]); return l && l.length === 1 ? l[0] : null; });
  const out: ReadAlongToken[] = [];
  let last: [number, number] | null = null;
  let prevEnd = -Infinity;
  valid.forEach(([start, end, key], i) => {
    if (start < prevEnd - 0.001) return; // cues must be in time order
    const list = where.get(key);
    if (!list) return;
    let hit: [number, number] | null = unique[i];
    if (!hit) {
      if (last) hit = list.find((p) => after(p, last!)) ?? null;
      else {
        const next = unique.slice(i + 1).find((u) => u !== null) ?? null;
        hit = next ? [...list].reverse().find((p) => after(next, p)) ?? list[0] : list[0];
      }
    }
    if (!hit) return;
    last = hit;
    prevEnd = end;
    out.push([key, start, end, hit[0], hit[1], null]);
  });
  return out;
}

/** The block being narrated at `seconds`; in a silent gap, the last one heard. Null before the first cue. */
export function followAt(tokens: ReadAlongToken[], seconds: number): FollowTarget | null {
  if (!tokens.length) return null;
  let i = tokenAt(tokens, seconds);
  if (i < 0) {
    let lo = 0, hi = tokens.length - 1;
    i = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (tokens[mid][1] <= seconds) { i = mid; lo = mid + 1; } else hi = mid - 1; }
    if (i < 0) return null;
  }
  const t = tokens[i];
  const span = t[2] - t[1];
  const frac = span > 0 ? Math.max(0, Math.min(1, (seconds - t[1]) / span)) : 0;
  return { chapterIndex: t[3] as number, block: t[4] as number, frac };
}

/** The share of cues that found a block: a host can hide the feature for an alignment that does not fit. */
export function matchRate(cues: AlignmentCue[], tokens: ReadAlongToken[]): number {
  return cues.length ? tokens.length / cues.length : 0;
}
