import type { BookDocument, Chapter } from './types';
import { wordCount } from './format';
import { cleanV2, splitV2, type ChapterContract } from './chapter-contract';
import { hasAnchors, splitBlocks, stripAnchors } from './anchors';

export class EmptyBookError extends Error {
  constructor() {
    super('Empty book text');
    this.name = 'EmptyBookError';
  }
}

/**
 * The three replacements the web reader applies before parsing
 * (resources/js/pages/ReaderPage.jsx), in the same order:
 *   1. strip ``` fences (with an optional language tag),
 *   2. strip leading whitespace on every line,
 *   3. drop a single leading `## ` heading line.
 */
export function preClean(raw: string): string {
  let md = raw;
  md = md.replace(/```\w*\n?/g, '');
  md = md.replace(/^[ \t]+/gm, '');
  md = md.replace(/^##\s[^\n]+\n+/, '');
  return md;
}

export interface RawChapter {
  title: string;
  content: string;
  level?: number;
  part_title?: string | null;
}

/** Port of the web `parseChapters()` in resources/js/lib/api.js. */
export function splitChapters(markdown: string, contract: ChapterContract = 'legacy-h3-v1', bookTitle = ''): RawChapter[] {
  if (contract === 'hierarchical-v2') return splitV2(markdown, bookTitle);
  if (!markdown) return [];
  const lines = markdown.split('\n');
  const chapters: RawChapter[] = [];
  let current: RawChapter | null = null;

  for (const line of lines) {
    const match = line.match(/^###\s+(.+)/);
    if (match) {
      if (current) chapters.push(current);
      current = { title: match[1].trim(), content: '' };
    } else if (current) {
      current.content += line + '\n';
    }
  }
  if (current) chapters.push(current);

  return chapters.map((ch) => ({ ...ch, content: ch.content.trim() }));
}

export function parseBook(raw: string, fallbackTitle: string, contract: ChapterContract = 'legacy-h3-v1'): BookDocument {
  if (!raw || !raw.trim()) throw new EmptyBookError();
  const md = contract === 'hierarchical-v2' ? cleanV2(raw) : preClean(raw);
  const parsed = splitChapters(md, contract, fallbackTitle);
  const rawChapters: RawChapter[] =
    parsed.length > 0 ? parsed : [{ title: fallbackTitle, content: md }];

  // A chapter whose Markdown carries anchors ({#path}, {v:path}) is structured: its blocks and paths come from the text.
  const chapters: Chapter[] = rawChapters.map((ch, index) => ({
    index,
    title: ch.title,
    markdown: ch.content,
    wordCount: wordCount(hasAnchors(ch.content) ? stripAnchors(ch.content) : ch.content),
    ...(contract === 'hierarchical-v2' ? { headingLevel: ch.level, partTitle: ch.part_title } : {}),
    ...(hasAnchors(ch.content) ? { blocks: splitBlocks(ch.content) } : {}),
  }));

  return { title: fallbackTitle, chapters, finishChapterIndex: null, chapterContract: contract };
}
