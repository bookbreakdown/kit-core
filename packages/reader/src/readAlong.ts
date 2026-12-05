import MarkdownIt from 'markdown-it';
import { chapterBlockPaths } from './markdown';
import {
  hasAnchors,
  followAt as coreFollowAt, matchRate as coreMatchRate, paragraphKey as coreParagraphKey, resolveCues as coreResolveCues,
  type AlignmentCue as CoreAlignmentCue, type BookDocument, type FollowTarget as CoreFollowTarget, type ReadAlongToken as CoreReadAlongToken,
} from '@libraryofages/kit-core';

/**
 * Read-along in the reader: the one implementation lives in kit-core (`read-along.ts`, `timing.ts`); this module
 * adds only what needs a Markdown parser (each chapter's top-level block keys, in the order `renderChapterHtml`
 * emits `#column > *`) and keeps the reader's earlier document-first signatures for hosts that still call them.
 */
export type AlignmentCue = CoreAlignmentCue;
export type ReadAlongToken = CoreReadAlongToken;
export type FollowTarget = CoreFollowTarget;
export const paragraphKey = coreParagraphKey;
export const followAt = coreFollowAt;
export const matchRate = coreMatchRate;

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

/** Every chapter's block keys: the default block paths for a book without structural anchors. */
export function documentBlockKeys(doc: BookDocument): string[][] {
  return doc.chapters.map((c) => chapterBlockKeys(c.markdown));
}

/**
 * The reader's default `readAlong.blockPaths`: a chapter whose Markdown carries anchors (`{#path}`, `{v:path}`) gives
 * each top-level block's structural path; any other chapter gives its paragraph keys (LOA's block cues), as before.
 */
export function documentBlockPaths(doc: BookDocument): string[][] {
  return doc.chapters.map((c) => (hasAnchors(c.markdown) ? chapterBlockPaths(c.markdown) : chapterBlockKeys(c.markdown)));
}

/** Cues (in narration order) → tokens on the reader document (kit-core `resolveCues` on the document's block keys). */
export function resolveCues(doc: BookDocument, cues: AlignmentCue[], blockKeys?: string[][]): ReadAlongToken[] {
  return coreResolveCues(blockKeys ?? documentBlockKeys(doc), cues);
}
