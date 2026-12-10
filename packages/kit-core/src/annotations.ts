/**
 * Annotations (one-app G3b): notes on the text, placed on structural anchors. Pure functions, no DOM, no dependencies.
 *
 * An annotation points at `{ editionRevisionId, path }` plus a word range. It is placed by its anchor only: the quote is
 * display text and is never matched against the text. An annotation for another revision, an unknown anchor or a bad
 * word range is not placed (it is returned in `dropped` with the reason, so a host can log it), never guessed.
 * Access (`free`, `preview`, `locked`) is the server's: the reader renders it as given.
 */
import { findAnchor, isAnchorPath } from './anchors';
import type { Access, AccessState, Annotation, AnnotationLink, BookDocument } from './types';

export const ACCESS_STATES: readonly AccessState[] = ['free', 'preview', 'locked'];

/**
 * An access block as received. A missing or unknown state is treated as `locked`: content the server did not clearly
 * open stays closed (fail closed), and the reader shows the offer slot rather than the body.
 */
export function parseAccess(raw: unknown): Access {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const state = (ACCESS_STATES as readonly string[]).includes(r.state as string) ? (r.state as AccessState) : 'locked';
  const out: Access = { state };
  if (typeof r.freeUntilSeconds === 'number' && Number.isFinite(r.freeUntilSeconds) && r.freeUntilSeconds >= 0) out.freeUntilSeconds = r.freeUntilSeconds;
  if (typeof r.fadeSeconds === 'number' && Number.isFinite(r.fadeSeconds) && r.fadeSeconds >= 0) out.fadeSeconds = r.fadeSeconds;
  const c = (r.commercial && typeof r.commercial === 'object' ? r.commercial : null) as Record<string, unknown> | null;
  if (c && typeof c.id === 'string' && c.id && typeof c.url === 'string' && c.url && typeof c.durationSeconds === 'number'
    && Number.isFinite(c.durationSeconds) && c.durationSeconds >= 0) {
    out.commercial = { id: c.id, url: c.url, durationSeconds: c.durationSeconds, label: typeof c.label === 'string' ? c.label : '' };
  }
  if (typeof r.offerKey === 'string' && r.offerKey) out.offerKey = r.offerKey;
  if (typeof r.label === 'string' && r.label) out.label = r.label;
  return out;
}

export type AnnotationDropReason = 'invalid' | 'other-revision' | 'no-anchor' | 'bad-words' | 'duplicate';

/** An annotation in its place: the chapter and top-level block holding its anchor. */
export interface PlacedAnnotation {
  annotation: Annotation;
  chapterIndex: number;
  block: number;
}

export interface AnnotationPlacement {
  placed: PlacedAnnotation[];
  dropped: Array<{ id: string | null; reason: AnnotationDropReason }>;
}

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const int = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

function parseLink(raw: unknown): AnnotationLink | null {
  if (!raw || typeof raw !== 'object') return null;
  const { label, href } = raw as Record<string, unknown>;
  if (!str(label) || !label.trim() || !str(href) || /[\s\\]/u.test(href)) return null;
  if (/^\/(?:read|read-document)\/[A-Za-z0-9_][A-Za-z0-9._:%-]*\/[A-Za-z0-9_][A-Za-z0-9._:%-]*(?:[?#]|$)/.test(href)) return { label, href };
  if (!/^https:\/\//i.test(href)) return null;
  try {
    const url = new URL(href);
    return url.hostname && !url.username && !url.password ? { label, href } : null;
  } catch {
    return null;
  }
}

/** The annotation as received, checked field by field; null when it cannot be shown safely. Access is re-read fail-closed. */
export function parseAnnotation(raw: unknown): Annotation | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const anchor = r.anchor as Record<string, unknown> | undefined;
  if (!str(r.id) || !anchor || !str(anchor.editionRevisionId) || !isAnchorPath(anchor.path)) return null;
  if (typeof r.title !== 'string' || typeof r.category !== 'string') return null;
  const access = parseAccess(r.access);
  const w = r.words as Record<string, unknown> | null | undefined;
  const out: Annotation = {
    id: r.id,
    anchor: { editionRevisionId: anchor.editionRevisionId, path: anchor.path },
    category: r.category,
    title: r.title,
    // Strip restricted content even when it arrived in the payload.
    body: access.state !== 'locked' && typeof r.body === 'string' ? r.body : null,
    audioUrl: access.state !== 'locked' && str(r.audioUrl) ? r.audioUrl : null,
    access,
  };
  if (access.state !== 'locked' && Array.isArray(r.links)) {
    const links = r.links.map(parseLink).filter((link): link is AnnotationLink => link !== null);
    if (links.length > 0) out.links = links;
  }
  if (w) out.words = { start: w.start as number, end: w.end as number };
  if (typeof r.quote === 'string') out.quote = r.quote;
  return out;
}

/**
 * Where each annotation goes in `doc`: its anchor's chapter and block, in reading order (chapter, block, first word, id).
 * Placed only when its revision is the document's (`doc.revisionId`, when the document has one), its anchor exists in
 * the document and its word range is whole numbers with start ≤ end.
 */
export function placeAnnotations(doc: BookDocument, annotations: readonly unknown[] | null | undefined): AnnotationPlacement {
  const placed: PlacedAnnotation[] = [];
  const dropped: AnnotationPlacement['dropped'] = [];
  const seen = new Set<string>();
  for (const raw of annotations ?? []) {
    const a = parseAnnotation(raw);
    const rawId = raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string' ? (raw as { id: string }).id : null;
    if (!a) { dropped.push({ id: rawId, reason: 'invalid' }); continue; }
    if (seen.has(a.id)) { dropped.push({ id: a.id, reason: 'duplicate' }); continue; }
    if (doc.revisionId && a.anchor.editionRevisionId !== doc.revisionId) { dropped.push({ id: a.id, reason: 'other-revision' }); continue; }
    if (a.words && !(int(a.words.start) && int(a.words.end) && a.words.start <= a.words.end)) { dropped.push({ id: a.id, reason: 'bad-words' }); continue; }
    const hit = findAnchor(doc, a.anchor.path);
    if (!hit) { dropped.push({ id: a.id, reason: 'no-anchor' }); continue; }
    seen.add(a.id);
    placed.push({ annotation: a, chapterIndex: hit.chapterIndex, block: hit.block });
  }
  placed.sort((x, y) => x.chapterIndex - y.chapterIndex || x.block - y.block
    || (x.annotation.words?.start ?? -1) - (y.annotation.words?.start ?? -1) || (x.annotation.id < y.annotation.id ? -1 : 1));
  return { placed, dropped };
}

/** What the page draws for one annotation: a mark over the word range at the anchor (the whole anchored text without one). */
export interface AnnotationMark {
  id: string;
  path: string;
  start: number | null;
  end: number | null;
  state: AccessState;
}

/** The marks of one chapter, for the page document. */
export function chapterMarks(placement: AnnotationPlacement, chapterIndex: number): AnnotationMark[] {
  return placement.placed.filter((p) => p.chapterIndex === chapterIndex).map(({ annotation: a }) => ({
    id: a.id, path: a.anchor.path, start: a.words ? a.words.start : null, end: a.words ? a.words.end : null, state: a.access.state,
  }));
}
