/**
 * Editions and parallel texts (one-app G3c). Pure functions, no DOM, no dependencies.
 *
 * A work (`bk_`) has editions (`ed_`): the text itself in one or more translations, a summary (a summary is an edition of
 * the work, never a separate title) and parallel texts (two editions read side by side). The reader switches edition in
 * place and keeps the reader's place by anchor: the same structural path when the other edition has it, else the nearest
 * enclosing path ("5:12" → "5", the summary's section for chapter 5), else the first path inside it ("5" → "5:1").
 * Places are matched by path only, never by text.
 */
import type { BookDocument, Chapter, ChapterBlock, Edition, EditionKind, Work } from './types';
import { chapterBlocks, findAnchor, isAnchorPath, markdownAnchors, stripAnchors } from './anchors';
import { wordCount } from './format';

export const EDITION_KINDS: readonly EditionKind[] = ['text', 'summary', 'parallel'];
export function isEditionKind(kind: unknown): kind is EditionKind {
  return typeof kind === 'string' && (EDITION_KINDS as readonly string[]).includes(kind);
}

export type EditionDropReason = 'no-id' | 'duplicate-id' | 'unknown-kind' | 'no-label' | 'parallel-needs-two-editions';
export interface ParsedWork { work: Work | null; dropped: Array<{ id: string | null; reason: EditionDropReason }> }

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * A work as the server sends it (camelCase, already mapped by the host), checked. An edition with no id, a repeated id,
 * an unknown kind or no label is dropped and reported; a parallel edition must name two other editions of the work.
 * The default edition is the server's when it is one of the editions, else the first text edition. Null: no usable edition.
 */
export function parseWork(raw: unknown): ParsedWork {
  const dropped: ParsedWork['dropped'] = [];
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = str(r.id);
  const title = str(r.title);
  if (!id || !title) return { work: null, dropped };
  const seen = new Set<string>();
  const editions: Edition[] = [];
  for (const e of Array.isArray(r.editions) ? r.editions as Array<Record<string, unknown>> : []) {
    const eid = str(e?.id);
    if (!eid) { dropped.push({ id: null, reason: 'no-id' }); continue; }
    if (seen.has(eid)) { dropped.push({ id: eid, reason: 'duplicate-id' }); continue; }
    if (!isEditionKind(e.kind)) { dropped.push({ id: eid, reason: 'unknown-kind' }); continue; }
    const label = str(e.label);
    if (!label) { dropped.push({ id: eid, reason: 'no-label' }); continue; }
    seen.add(eid);
    const ed: Edition = { id: eid, label, kind: e.kind };
    const revisionId = str(e.revisionId); if (revisionId) ed.revisionId = revisionId;
    const description = str(e.description); if (description) ed.description = description;
    if (Array.isArray(e.parallelOf)) ed.parallelOf = (e.parallelOf as unknown[]).map(str).filter((x): x is string => !!x);
    editions.push(ed);
  }
  const ids = new Set(editions.map((e) => e.id));
  const kept = editions.filter((e) => {
    if (e.kind !== 'parallel') return true;
    const ok = (e.parallelOf ?? []).length === 2 && e.parallelOf!.every((p) => p !== e.id && ids.has(p));
    if (!ok) dropped.push({ id: e.id, reason: 'parallel-needs-two-editions' });
    return ok;
  });
  if (!kept.length) return { work: null, dropped };
  const asked = str(r.defaultEditionId);
  const defaultEditionId = asked && kept.some((e) => e.id === asked) ? asked : (kept.find((e) => e.kind === 'text') ?? kept[0]).id;
  return { work: { id, title, editions: kept, defaultEditionId }, dropped };
}

/** The edition a reader opens with: the work's default. */
export function defaultEdition(work: Work): Edition {
  return work.editions.find((e) => e.id === work.defaultEditionId) ?? work.editions[0];
}

/** The paths enclosing `path`, nearest first: "I.2.3.1" → ["I.2.3", "I.2", "I"], "5:12" → ["5"]. */
export function ancestorPaths(path: string): string[] {
  const out: string[] = [];
  for (let i = path.length - 1; i > 0; i--) if (path[i] === ':' || path[i] === '.') out.push(path.slice(0, i));
  return out;
}

/** Every anchor path in the document, in reading order, with its chapter. */
export function documentAnchors(doc: BookDocument): Array<{ path: string; chapterIndex: number }> {
  const out: Array<{ path: string; chapterIndex: number }> = [];
  for (const ch of doc.chapters) {
    for (const b of chapterBlocks(ch)) {
      const inBlock = markdownAnchors(b.markdown);
      const paths = b.path && !inBlock.includes(b.path) ? [b.path, ...inBlock] : inBlock;
      for (const p of paths) out.push({ path: p, chapterIndex: ch.index });
    }
  }
  return out;
}

export type AnchorMatch = 'exact' | 'enclosing' | 'within';
export interface CorrespondingAnchor { path: string; chapterIndex: number; match: AnchorMatch }

/**
 * The place in `doc` that corresponds to `path` from another edition of the same work: the same path; else the nearest
 * enclosing path the document has ("5:12" in a summary with one section per chapter → "5"); else the first path inside it
 * ("5" in a verse-numbered text → "5:1"). Null when the document has nothing at or around that place.
 */
export function correspondingAnchor(doc: BookDocument, path: string | null | undefined): CorrespondingAnchor | null {
  if (!path || !isAnchorPath(path)) return null;
  const exact = findAnchor(doc, path);
  if (exact) return { path, chapterIndex: exact.chapterIndex, match: 'exact' };
  for (const up of ancestorPaths(path)) {
    const hit = findAnchor(doc, up);
    if (hit) return { path: up, chapterIndex: hit.chapterIndex, match: 'enclosing' };
  }
  const inside = documentAnchors(doc).find((a) => a.path.startsWith(`${path}:`) || a.path.startsWith(`${path}.`));
  return inside ? { path: inside.path, chapterIndex: inside.chapterIndex, match: 'within' } : null;
}

export interface ParallelOptions {
  /** The parallel edition's revision (notes and positions key on it). Default `parallel:<a>+<b>`. */
  revisionId?: string;
  title?: string;
}

/**
 * A parallel text: the primary edition's blocks, each followed by the secondary edition's block at the same path, drawn
 * with the `parallel` role. Paths stay the primary's (the secondary block carries none, so "Go to", positions and
 * read-along of the primary work unchanged); a secondary block with no counterpart path is not shown.
 */
export function parallelDocument(primary: BookDocument, secondary: BookDocument, options: ParallelOptions = {}): BookDocument {
  const second = new Map<string, ChapterBlock>();
  for (const ch of secondary.chapters) for (const b of chapterBlocks(ch)) if (b.path && !second.has(b.path)) second.set(b.path, b);
  const chapters: Chapter[] = primary.chapters.map((ch) => {
    const blocks: ChapterBlock[] = [];
    for (const b of chapterBlocks(ch)) {
      blocks.push(b);
      const other = b.path && !b.hold ? second.get(b.path) : undefined;
      if (!other || other.hold) continue;
      const text = stripAnchors(other.markdown).replace(/^\s*(?:\{\.[a-z-]+\})*/, '').trim();
      // Headings are not repeated: the primary's heading already names the place.
      if (!text || /^#{1,6}\s/.test(text)) continue;
      blocks.push({ markdown: `{.parallel}${text}`, role: 'parallel' });
    }
    const markdown = blocks.map((b) => b.markdown).join('\n\n');
    return { ...ch, markdown, wordCount: wordCount(stripAnchors(markdown)), blocks };
  });
  return {
    ...primary,
    title: options.title ?? primary.title,
    revisionId: options.revisionId ?? `parallel:${primary.revisionId ?? primary.title}+${secondary.revisionId ?? secondary.title}`,
    chapters,
  };
}
