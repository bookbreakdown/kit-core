/**
 * Structural anchors in the book document (one-app G3a). Pure functions, no DOM, no dependencies.
 *
 * A block's `path` is its structural address inside the edition revision ("1:26" chapter 1 verse 26, "I.2.3.1" Part I,
 * Question 2, Article 3, paragraph 1). It is born with the revision (written by whoever builds the document) and never
 * computed from rendered text. The chapter Markdown carries the same paths inline, so a document that travels as Markdown
 * alone (a download, a cache) keeps them:
 *
 *   {#path}         at the start of a block: the block's anchor, not displayed.
 *   {v:path}        a verse marker: the renderer draws its number as a superscript (Kindle Bible style) and puts the
 *   {v:path|label}  anchor on that element. The label defaults to the last segment of the path ("1:26" → "26").
 *
 * A block's path is its leading `{#path}`, else its leading verse marker. A verse marker in the middle of a block is
 * an anchor too (several verses in one paragraph); `findAnchor` finds it in its block.
 */
import type { BookDocument, Chapter, ChapterBlock, TocNode } from './types';
import { wordCount } from './format';

const PATH = '[A-Za-z0-9][A-Za-z0-9.:_-]*';
const MARKER = new RegExp(`\\{(#|v:)(${PATH})(?:\\|([^{}\\n]{1,16}))?\\}`, 'g');
const LEADING = new RegExp(`^\\s*(?:#{1,6}[ \\t]+)?\\{(#|v:)(${PATH})(?:\\|[^{}\\n]{1,16})?\\}`);

export interface VerseMark { path: string; label: string }

/** A path's display number: its last ":" or "." segment ("1:26" → "26", "I.2.3.4" → "4"). */
export function defaultVerseLabel(path: string): string {
  const parts = path.split(/[:.]/);
  return parts[parts.length - 1] || path;
}

export function isAnchorPath(path: unknown): path is string {
  return typeof path === 'string' && new RegExp(`^${PATH}$`).test(path);
}

/** The inline verse marker for `path` (label only when it differs from the default). */
export function verseMarker(path: string, label?: string | null): string {
  if (!isAnchorPath(path)) throw new Error(`Invalid anchor path: ${path}`);
  const l = label && label !== defaultVerseLabel(path) ? `|${label.replace(/[{}|\n]/g, '').slice(0, 16)}` : '';
  return `{v:${path}${l}}`;
}

/** The silent block anchor for `path`. */
export function blockAnchor(path: string): string {
  if (!isAnchorPath(path)) throw new Error(`Invalid anchor path: ${path}`);
  return `{#${path}}`;
}

/** Every verse marker in a Markdown string, in order. */
export function verseMarks(markdown: string): VerseMark[] {
  const out: VerseMark[] = [];
  for (const m of (markdown || '').matchAll(MARKER)) {
    if (m[1] === 'v:') out.push({ path: m[2], label: m[3] ?? defaultVerseLabel(m[2]) });
  }
  return out;
}

/** Every anchor path written in a Markdown string (block anchors and verse markers), in order. */
export function markdownAnchors(markdown: string): string[] {
  return [...(markdown || '').matchAll(MARKER)].map((m) => m[2]);
}

/** The path a block's Markdown declares at its start, or undefined. */
export function leadingPath(markdown: string): string | undefined {
  const m = (markdown || '').match(LEADING);
  return m ? m[2] : undefined;
}

/** The Markdown without anchor markers (block anchors removed; verse markers removed, numbers included). */
export function stripAnchors(markdown: string): string {
  return (markdown || '').replace(MARKER, '');
}

export function hasAnchors(markdown: string): boolean {
  MARKER.lastIndex = 0;
  return new RegExp(MARKER.source).test(markdown || '');
}

/** Blank-line-separated top-level blocks of a chapter's Markdown, each with the path it declares. */
export function splitBlocks(markdown: string): ChapterBlock[] {
  return (markdown || '').split(/\n[ \t]*\n+/).map((s) => s.trim()).filter((s) => s.length > 0).map((md) => {
    const path = leadingPath(md);
    return path ? { markdown: md, path } : { markdown: md };
  });
}

/** What a host (or the content API) knows about one block when it builds a structured chapter. */
export interface BlockSource {
  /** The block's Markdown without markers (one paragraph, or a heading line). */
  markdown: string;
  path?: string | null;
  /** Draw a verse number for this block: true for the default label, or the label to draw (EC `display_number`). */
  verse?: boolean | string | null;
}

/**
 * A structured chapter: each block's anchor written into its Markdown (a verse marker or a silent block anchor) and
 * recorded in `blocks`, so the document carries its paths both as data and inside the text it renders.
 */
export function chapterFromBlocks(index: number, title: string, sources: BlockSource[], extra: Partial<Chapter> = {}): Chapter {
  const blocks: ChapterBlock[] = sources.map((b) => {
    const body = (b.markdown || '').trim();
    if (!b.path) return { markdown: body };
    const heading = body.match(/^(#{1,6}[ \t]+)([\s\S]*)$/);
    const marker = b.verse ? verseMarker(b.path, typeof b.verse === 'string' ? b.verse : null) : blockAnchor(b.path);
    return { markdown: heading ? `${heading[1]}${marker}${heading[2]}` : `${marker}${body}`, path: b.path };
  });
  const markdown = blocks.map((b) => b.markdown).join('\n\n');
  return { index, title, markdown, wordCount: wordCount(stripAnchors(markdown)), blocks, ...extra };
}

/** A chapter's blocks: the ones it carries, else the ones its Markdown declares. */
export function chapterBlocks(chapter: Chapter): ChapterBlock[] {
  return chapter.blocks && chapter.blocks.length ? chapter.blocks : splitBlocks(chapter.markdown);
}

/** True when any chapter carries a structural anchor. */
export function documentHasAnchors(doc: BookDocument): boolean {
  return doc.chapters.some((c) => (c.blocks ?? []).some((b) => !!b.path) || hasAnchors(c.markdown));
}

export interface AnchorHit { chapterIndex: number; block: number }

/** Where `path` is in the document: its block, or the block holding a verse marker with that path. Null if absent. */
export function findAnchor(doc: BookDocument, path: string): AnchorHit | null {
  if (!isAnchorPath(path)) return null;
  for (const ch of doc.chapters) {
    const blocks = chapterBlocks(ch);
    const own = blocks.findIndex((b) => b.path === path);
    if (own >= 0) return { chapterIndex: ch.index, block: own };
  }
  for (const ch of doc.chapters) {
    const blocks = chapterBlocks(ch);
    const inner = blocks.findIndex((b) => markdownAnchors(b.markdown).includes(path));
    if (inner >= 0) return { chapterIndex: ch.index, block: inner };
  }
  return null;
}

/** Each chapter's verse marks, for a "Go to chapter › verse" picker. Chapters without verses have []. */
export function chapterVerses(doc: BookDocument): VerseMark[][] {
  return doc.chapters.map((c) => verseMarks(c.markdown));
}

/**
 * The document's navigation tree: `doc.toc` when the host gave one (Part › Question › Article), else built from the
 * chapters: a part (`partTitle`) holds its chapters, every other chapter is a top-level node.
 */
export function bookToc(doc: BookDocument): TocNode[] {
  if (doc.toc && doc.toc.length) return doc.toc;
  const out: TocNode[] = [];
  let part: TocNode | null = null;
  for (const ch of doc.chapters) {
    const leaf: TocNode = { id: `ch:${ch.index}`, title: ch.title, chapterIndex: ch.index, children: [] };
    const first = chapterBlocks(ch)[0]?.path;
    if (first) leaf.path = first;
    if (ch.partTitle) {
      if (!part || part.title !== ch.partTitle) {
        part = { id: `part:${ch.index}`, title: ch.partTitle, chapterIndex: ch.index, children: [] };
        out.push(part);
      }
      part.children.push(leaf);
    } else {
      part = null;
      out.push(leaf);
    }
  }
  return out;
}

/** Depth-first walk of a TOC tree. */
export function flattenToc(nodes: TocNode[], depth = 0): Array<{ node: TocNode; depth: number }> {
  return nodes.flatMap((node) => [{ node, depth }, ...flattenToc(node.children, depth + 1)]);
}
