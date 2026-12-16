/**
 * Timing contract v2: one narration's timing for one edition revision, at block or word granularity.
 *
 * One timing file per (edition revision, audio object sha256). It holds either block cues
 * `[start, end, path]` (LOA's AlignmentPublisher) or word tokens `[word, start, end, path, wordIdx]`
 * (EC's TimingAligner). `path` is the structural address of a block inside the revision: an EC verse
 * `"1:3"` (chapter 1 verse 3) or its chapter heading `"1"`; for a book without structure, LOA's
 * paragraph key (`paragraphKey()` of the block's Markdown source). Paths are born with the revision and
 * never computed from rendered text by the server; the host tells the reader which path each of its
 * blocks carries (`blockPaths`), and resolving is an exact lookup, never a text search.
 *
 * The adapters below are pure: the servers keep publishing what they publish today (LOA alignment v1,
 * EC `timings` tokens) and the client maps it once. Anything malformed is "no timing", never an error.
 */
import { resolveCues, type ReadAlongToken } from './read-along';
import type { Anchor } from './types';
export type { Anchor } from './types';

/** `[start_s, end_s, path]`: one narrated block. */
export type BlockCue = [number, number, string];
/** `[word, start_s, end_s, path, wordIdx]`: one narrated word, `wordIdx` counted from 0 inside its block. */
export type WordToken = [string, number, number, string, number];

interface TimingBase {
  v: 2;
  /** The edition revision the paths belong to (`loa:<text_id>`, `ec:<text_edition_version_id>`, or a registry id). */
  revisionId: string;
  /** sha256 of the audio object the times are measured on; null when the source did not record it. */
  audioSha256: string | null;
}
export interface BlockTiming extends TimingBase { granularity: 'block'; cues: BlockCue[] }
export interface WordTiming extends TimingBase { granularity: 'word'; tokens: WordToken[] }
export type Timing = BlockTiming | WordTiming;


/** What the reader needs from a player to follow: the last engine sample (interpolated between samples by the reader). */
export interface PlaybackClock {
  positionSeconds: number;
  playing: boolean;
  rate: number;
  controlRevision?: number;
  /** Changes when the listener explicitly starts or resumes narration. */
  playRevision?: number;
}

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const str = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const sha = (x: unknown): string | null => (typeof x === 'string' && /^[a-f0-9]{64}$/i.test(x) ? x.toLowerCase() : null);

/** LOA alignment v1 (`{ v: 1, text_id, audio_sha256, cues: [[start, end, paragraphKey]] }`) → block timing. */
export function fromLoaAlignment(raw: unknown, revisionId?: string): BlockTiming | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1 || !Array.isArray(r.cues)) return null;
  const cues = (r.cues as unknown[]).filter((c): c is BlockCue => Array.isArray(c) && c.length >= 3
    && num(c[0]) && num(c[1]) && c[1] >= c[0] && str(c[2])).map((c) => [c[0], c[1], c[2]] as BlockCue);
  if (!cues.length) return null;
  const rev = revisionId ?? (r.text_id !== undefined && r.text_id !== null ? `loa:${String(r.text_id)}` : null);
  if (!rev) return null;
  return { v: 2, granularity: 'block', revisionId: rev, audioSha256: sha(r.audio_sha256), cues };
}

/**
 * EC timings (`{ text_edition_version_id, chapter, tokens: [[word, start, end, chapter, verse|null, wordIdx|null]] }`)
 * → word timing. A verse token's path is `"<chapter>:<verse>"`; a token with no verse is the spoken chapter
 * heading, path `"<chapter>"`, numbered by its order inside that heading.
 */
export function fromEcTimings(raw: unknown, audioSha256: string | null = null): WordTiming | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = (raw as Record<string, unknown>).data && typeof (raw as Record<string, unknown>).data === 'object'
    ? (raw as { data: Record<string, unknown> }).data : raw as Record<string, unknown>;
  if (!Array.isArray(r.tokens) || !num(r.text_edition_version_id)) return null;
  const tokens: WordToken[] = [];
  const headingCount = new Map<number, number>();
  for (const t of r.tokens as unknown[]) {
    if (!Array.isArray(t) || t.length < 5 || typeof t[0] !== 'string' || !num(t[1]) || !num(t[2]) || t[2] < t[1] || !num(t[3])) continue;
    const chapter = t[3];
    if (num(t[4])) {
      if (!num(t[5])) continue;
      tokens.push([t[0], t[1], t[2], `${chapter}:${t[4]}`, t[5]]);
    } else {
      const i = headingCount.get(chapter) ?? 0;
      headingCount.set(chapter, i + 1);
      tokens.push([t[0], t[1], t[2], `${chapter}`, i]);
    }
  }
  if (!tokens.length) return null;
  return { v: 2, granularity: 'word', revisionId: `ec:${r.text_edition_version_id}`, audioSha256: sha(audioSha256), tokens };
}

/** Any timing a host may receive: v2 as published, LOA alignment v1 or EC timings. Malformed → null. */
export function parseTiming(raw: unknown): Timing | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v === 2) {
    if (!str(r.revisionId)) return null;
    const base = { v: 2 as const, revisionId: r.revisionId, audioSha256: sha(r.audioSha256) };
    if (r.granularity === 'block' && Array.isArray(r.cues)) {
      const cues = (r.cues as unknown[]).filter((c): c is BlockCue => Array.isArray(c) && num(c[0]) && num(c[1]) && c[1] >= c[0] && str(c[2]));
      return cues.length ? { ...base, granularity: 'block', cues } : null;
    }
    if (r.granularity === 'word' && Array.isArray(r.tokens)) {
      const tokens = (r.tokens as unknown[]).filter((t): t is WordToken => Array.isArray(t) && typeof t[0] === 'string'
        && num(t[1]) && num(t[2]) && t[2] >= t[1] && str(t[3]) && num(t[4]) && t[4] >= 0);
      return tokens.length ? { ...base, granularity: 'word', tokens } : null;
    }
    return null;
  }
  if (r.v === 1) return fromLoaAlignment(raw);
  return fromEcTimings(raw);
}

/** Read-along accepts the whole v2 word file only when the active edition and recording match it. */
export function parseBoundWordTiming(raw: unknown, revisionId: string | null | undefined, recordingHash: string | null | undefined): WordTiming | null {
  if (!raw || typeof raw !== 'object' || !revisionId) return null;
  const expectedHash = sha(recordingHash);
  if (!expectedHash) return null;
  const file = raw as Record<string, unknown>;
  if (file.v !== 2 || !Array.isArray(file.tokens)) return null;
  const timing = parseTiming(file);
  if (timing?.granularity !== 'word' || timing.revisionId !== revisionId || timing.audioSha256 !== expectedHash
    || timing.tokens.length !== file.tokens.length) return null;
  let lastStart = -Infinity;
  for (const [word, start, , , index] of timing.tokens) {
    if (!word.trim() || start < 0 || start < lastStart || !Number.isSafeInteger(index)) return null;
    lastStart = start;
  }
  return timing;
}

/** Every anchor the timing points at, in narration order, without repeats. */
export function timingAnchors(timing: Timing): Anchor[] {
  const seen = new Set<string>();
  const out: Anchor[] = [];
  const paths = timing.granularity === 'block' ? timing.cues.map((c) => c[2]) : timing.tokens.map((t) => t[3]);
  for (const path of paths) {
    if (seen.has(path)) continue;
    seen.add(path);
    out.push({ editionRevisionId: timing.revisionId, path });
  }
  return out;
}

/**
 * A timing placed on the reader's blocks. `blockPaths[chapterIndex][block]` is the path of each top-level
 * block in the order the renderer emits it ('' for a block with none). The result is the follow token shape
 * `[path, start, end, chapterIndex, block, wordIdx|null]` in time order; tokens whose path the reader does not
 * have are dropped. Block cues keep the duplicate-paragraph rule of `resolveCues`; word paths are unique.
 */
export function resolveTiming(timing: Timing, blockPaths: string[][]): ReadAlongToken[] {
  if (timing.granularity === 'block') return resolveCues(blockPaths, timing.cues);
  const where = new Map<string, [number, number]>();
  blockPaths.forEach((paths, ci) => paths.forEach((p, bi) => { if (p && !where.has(p)) where.set(p, [ci, bi]); }));
  const out: ReadAlongToken[] = [];
  let prevStart = -Infinity;
  for (const [, start, end, path, wordIdx] of timing.tokens) {
    if (start < prevStart - 0.001) continue; // tokens must be in time order for the follow's binary search
    const hit = where.get(path);
    if (!hit) continue;
    prevStart = start;
    out.push([path, start, end, hit[0], hit[1], wordIdx]);
  }
  return out;
}

/** The share of the timing's entries placed on the reader's blocks. */
export function timingMatchRate(timing: Timing, tokens: ReadAlongToken[]): number {
  const n = timing.granularity === 'block' ? timing.cues.length : timing.tokens.length;
  return n ? tokens.length / n : 0;
}

/** Follow only word timings that map to every requested block in the displayed edition. */
export function timingTokens(timing: Timing | null, blockPaths: string[][]): ReadAlongToken[] {
  if (timing?.granularity !== 'word') return [];
  const tokens = resolveTiming(timing, blockPaths);
  return tokens.length === timing.tokens.length ? tokens : [];
}
