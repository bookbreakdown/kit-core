/**
 * Read-along, the platform-free part: the narration's paragraph cues placed on a reader's blocks,
 * and the block being narrated at a moment. No DOM, no React, no dependencies, so the website's
 * reader and the app's reader run the same matching and the same follow rule.
 *
 * A cue is `[start_s, end_s, key]` for one narrated paragraph, from the host's alignment file
 * (`{ v: 1, cues: [...] }`, published beside each audio chapter). The key is `paragraphKey()` of the
 * paragraph's Markdown source; the server computes it with the same rule
 * (App\Services\ReadAlong\ParagraphKey). Matching is an exact key lookup, never a text search, so a
 * paragraph the reader splits differently has no diagnostic match.
 *
 * The host supplies each chapter's block keys in the order its renderer emits top-level elements
 * (the app from markdown-it, the website from its Markdown renderer's tree), so `block` below is
 * always an index the host can look up in its own DOM.
 */

export type AlignmentCue = [number, number, string];
/** `[key|path, start, end, chapterIndex, block, wordIdx|null]`, the Bible app's Book Sync token shape (wordIdx for word timing). */
export type ReadAlongToken = [string, number, number, number | null, number | null, number | null];
export interface FollowTarget {
  chapterIndex: number;
  block: number;
  /** 0..1 through the block, for blocks spanning pages. */
  frac: number;
  /** Word timing only: the narrated word, counted from 0 inside the block. */
  word?: number;
  /** Outside the word interval, keep its page anchor without marking it. */
  silent?: true;
}
export interface ChapterAlignment { chapterNumber: number; duration: number; cues: AlignmentCue[] }

/** Below this share of cues placed on the reader's text, the alignment is for another edition: hide the feature. */
export const READ_ALONG_MIN_MATCH = 0.6;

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

/** Defensive parse of an alignment file: anything unexpected is "no alignment", never an error. */
export function parseAlignment(raw: unknown): ChapterAlignment | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || !Array.isArray(r.cues)) return null;
  const cues = (r.cues as unknown[]).filter((c): c is AlignmentCue => Array.isArray(c) && c.length >= 3
    && typeof c[0] === 'number' && typeof c[1] === 'number' && typeof c[2] === 'string');
  if (!cues.length) return null;
  return { chapterNumber: Number(r.chapter_number) || 0, duration: Number(r.duration) || 0, cues };
}

/** The token whose [start, end) holds `seconds`, or -1 (binary search; tokens are in time order). */
export function tokenAt(tokens: ReadAlongToken[], seconds: number): number {
  let lo = 0, hi = tokens.length - 1, found = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (tokens[mid][1] <= seconds) { found = mid; lo = mid + 1; } else hi = mid - 1; }
  return found >= 0 && seconds < tokens[found][2] ? found : -1;
}

/**
 * Cues (in narration order) → tokens on the reader's blocks. A key that occurs more than once (scene
 * breaks, repeated refrains) takes its first occurrence after the previous match, so the follow never
 * jumps backwards to an earlier duplicate.
 */
export function resolveCues(blockKeys: string[][], cues: AlignmentCue[]): ReadAlongToken[] {
  const where = new Map<string, Array<[number, number]>>();
  blockKeys.forEach((keys, ci) => keys.forEach((k, bi) => {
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

/** The current follow position. The last word remains a navigation anchor in silence without a visible mark. */
export function followAt(tokens: ReadAlongToken[], seconds: number): FollowTarget | null {
  if (!tokens.length) return null;
  let i = tokenAt(tokens, seconds);
  const silent = i < 0;
  if (silent) {
    let lo = 0, hi = tokens.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (tokens[mid][1] <= seconds) { i = mid; lo = mid + 1; } else hi = mid - 1; }
    if (i < 0) return null;
  }
  const t = tokens[i];
  const span = t[2] - t[1];
  const frac = span > 0 ? Math.max(0, Math.min(1, (seconds - t[1]) / span)) : 0;
  const target: FollowTarget = { chapterIndex: t[3] as number, block: t[4] as number, frac };
  if (typeof t[5] === 'number') {
    target.word = t[5];
    if (silent) target.silent = true;
  }
  return target;
}

/** A follow target's identity at the granularity that moves the screen: the word, else an eighth of the block. */
export function followKey(target: FollowTarget | null): string {
  if (!target) return '';
  return target.word !== undefined
    ? `${target.chapterIndex}:${target.block}:w${target.word}${target.silent ? ':silent' : ''}`
    : `${target.chapterIndex}:${target.block}:${Math.floor(Math.max(0, Math.min(0.999, target.frac)) * 8)}`;
}

/** The share of cues that found a block. */
export function matchRate(cues: AlignmentCue[], tokens: ReadAlongToken[]): number {
  return cues.length ? tokens.length / cues.length : 0;
}

/** Tokens for one alignment on one reader's blocks, or [] when it does not fit this edition. */
export function readAlongTokens(blockKeys: string[][], alignment: ChapterAlignment | null): ReadAlongToken[] {
  if (!alignment) return [];
  const tokens = resolveCues(blockKeys, alignment.cues);
  return matchRate(alignment.cues, tokens) >= READ_ALONG_MIN_MATCH ? tokens : [];
}
