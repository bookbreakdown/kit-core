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
 *
 * Block attributes (one-app G3b), also at the start of a block, before its anchor:
 *   {.role}         the block's role (scripture, prayer, reflection, quote), styled by the theme. Unknown roles are dropped.
 *   {hold:from~to}  the block is a hold: the range from…to is not in this edition and the block's text is the notice shown
 *   {hold:from}     in its place. The block's path is `from`; both ends are anchors.
 */
import type { BlockRole, BookDocument, Chapter, ChapterBlock, Hold, TocNode } from './types';
import { wordCount } from './format';
import { shownTitle } from './chapter-contract';

const PATH = '[A-Za-z0-9][A-Za-z0-9.:_-]*';
const MARKER = new RegExp(`\\{(#|v:)(${PATH})(?:\\|([^{}\\n]{1,16}))?\\}`, 'g');
const ROLE = /\{\.([a-z][a-z-]{0,23})\}/g;
const HOLD = new RegExp(`\\{hold:(${PATH})(?:~(${PATH}))?\\}`, 'g');
/** One leading marker of any kind (anchor, role, hold), after an optional heading prefix. */
const LEAD_ONE = new RegExp(`^(?:\\{(#|v:)(${PATH})(?:\\|[^{}\\n]{1,16})?\\}|\\{\\.([a-z][a-z-]{0,23})\\}|\\{hold:(${PATH})(?:~(${PATH}))?\\})`);

export const BLOCK_ROLES: readonly BlockRole[] = ['scripture', 'prayer', 'reflection', 'quote', 'parallel', 'question', 'answer'];
export function isBlockRole(role: unknown): role is BlockRole {
  return typeof role === 'string' && (BLOCK_ROLES as readonly string[]).includes(role);
}

export interface BlockAttributes { path?: string; role?: BlockRole; hold?: Hold }

/** What a block's leading markers declare: its path (anchor, verse or hold start), role and hold. */
export function blockAttributes(markdown: string): BlockAttributes {
  let rest = (markdown || '').replace(/^\s*(?:#{1,6}[ \t]+)?/, '');
  const out: BlockAttributes = {};
  for (let m = rest.match(LEAD_ONE); m; m = rest.match(LEAD_ONE)) {
    if (m[1] && out.path === undefined) out.path = m[2];
    else if (m[3]) { if (isBlockRole(m[3]) && !out.role) out.role = m[3]; }
    else if (m[4] && !out.hold) {
      out.hold = m[5] && m[5] !== m[4] ? { from: m[4], to: m[5] } : { from: m[4] };
      if (out.path === undefined) out.path = m[4];
    }
    // A verse marker is content: the verse's text follows it, so it ends the leading attributes.
    if (m[1] === 'v:') break;
    rest = rest.slice(m[0].length);
  }
  return out;
}

/** The marker that opens a block with `role` (nothing for no role). */
export function roleMarker(role: BlockRole | null | undefined): string {
  return role && isBlockRole(role) ? `{.${role}}` : '';
}

/** The marker that opens a hold block for the range `from`…`to`. */
export function holdMarker(hold: Hold): string {
  if (!isAnchorPath(hold.from) || (hold.to && !isAnchorPath(hold.to))) throw new Error(`Invalid hold range: ${hold.from}~${hold.to ?? ''}`);
  return hold.to && hold.to !== hold.from ? `{hold:${hold.from}~${hold.to}}` : `{hold:${hold.from}}`;
}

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

/** Every anchor path written in a Markdown string (block anchors, verse markers and both ends of a hold), in order. */
export function markdownAnchors(markdown: string): string[] {
  const out: Array<[number, string]> = [];
  for (const m of (markdown || '').matchAll(MARKER)) out.push([m.index ?? 0, m[2]]);
  for (const m of (markdown || '').matchAll(HOLD)) { out.push([m.index ?? 0, m[1]]); if (m[2]) out.push([(m.index ?? 0) + 0.5, m[2]]); }
  return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

/** The path a block's Markdown declares at its start, or undefined. */
export function leadingPath(markdown: string): string | undefined {
  return blockAttributes(markdown).path;
}

/** The Markdown without markers (anchors, verse markers with their numbers, roles and holds). */
export function stripAnchors(markdown: string): string {
  return (markdown || '').replace(MARKER, '').replace(ROLE, '').replace(HOLD, '');
}

export function hasAnchors(markdown: string): boolean {
  return new RegExp(MARKER.source).test(markdown || '') || new RegExp(HOLD.source).test(markdown || '');
}

/** Blank-line-separated top-level blocks of a chapter's Markdown, each with the path it declares. */
export function splitBlocks(markdown: string): ChapterBlock[] {
  return (markdown || '').split(/\n[ \t]*\n+/).map((s) => s.trim()).filter((s) => s.length > 0).map((md) => {
    const a = blockAttributes(md);
    const block: ChapterBlock = { markdown: md };
    if (a.path) block.path = a.path;
    if (a.role) block.role = a.role;
    if (a.hold) block.hold = a.hold;
    return block;
  });
}

/** What a host (or the content API) knows about one block when it builds a structured chapter. */
export interface BlockSource {
  /** The block's Markdown without markers (one paragraph, or a heading line). */
  markdown: string;
  path?: string | null;
  /** Draw a verse number for this block: true for the default label, or the label to draw (EC `display_number`). */
  verse?: boolean | string | null;
  /** The block's role (prayer, reflection…). */
  role?: BlockRole | null;
  /** The block is a hold: this range is not in the edition and `markdown` is the notice text. Its path is `hold.from`. */
  hold?: Hold | null;
}

/**
 * A structured chapter: each block's anchor written into its Markdown (a verse marker or a silent block anchor) and
 * recorded in `blocks`, so the document carries its paths both as data and inside the text it renders.
 */
export function chapterFromBlocks(index: number, title: string, sources: BlockSource[], extra: Partial<Chapter> = {}): Chapter {
  const blocks: ChapterBlock[] = sources.map((b) => {
    const body = (b.markdown || '').trim();
    const role = isBlockRole(b.role) ? b.role : undefined;
    const hold = b.hold ? { from: b.hold.from, ...(b.hold.to && b.hold.to !== b.hold.from ? { to: b.hold.to } : {}) } : undefined;
    const path = hold ? hold.from : b.path || undefined;
    const lead = roleMarker(role) + (hold ? holdMarker(hold) : path ? (b.verse ? verseMarker(path, typeof b.verse === 'string' ? b.verse : null) : blockAnchor(path)) : '');
    const heading = body.match(/^(#{1,6}[ \t]+)([\s\S]*)$/);
    const block: ChapterBlock = { markdown: heading ? `${heading[1]}${lead}${heading[2]}` : `${lead}${body}` };
    if (path) block.path = path;
    if (role) block.role = role;
    if (hold) block.hold = hold;
    return block;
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
    const leaf: TocNode = { id: `ch:${ch.index}`, title: shownTitle(ch, doc.title), chapterIndex: ch.index, children: [] };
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
