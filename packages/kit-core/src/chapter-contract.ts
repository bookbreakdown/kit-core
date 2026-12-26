/** A persisted body revision chooses its parser. Old downloads remain byte/layout compatible. */
export type ChapterContract = 'legacy-h3-v1' | 'hierarchical-v2';
export interface StructuredChapter {
  title: string;
  content: string;
  level: number;
  part_title: string | null;
}

export function cleanV2(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').replace(/^[ \t]*```[^\n]*\n?/gm, '');
}

/** H2 sections/parts and H3 chapters, with all prefatory prose retained. */
export function splitV2(raw: string, bookTitle = ''): StructuredChapter[] {
  let lines = cleanV2(raw).split('\n');
  const heading = (line: string) => line.match(/^[ \t]{0,3}(#{2,3})[ \t]+(.+?)\s*$/);
  const normal = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const first = lines.findIndex((line) => line.trim() !== '');
  const title = first >= 0 ? lines[first].match(/^[ \t]{0,3}#{1,2}[ \t]+(.+?)\s*$/) : null;
  // Position alone never makes a heading a disposable title. A sole H2 poem stays.
  if (title && bookTitle && normal(title[1]) === normal(bookTitle) && lines.slice(first + 1).some((line) => heading(line))) lines = lines.filter((_, index) => index !== first);
  const blocks: Array<{ title: string; level: number; lines: string[] }> = [];
  let current = { title: 'Front matter', level: 0, lines: [] as string[] };
  for (const line of lines) {
    const match = heading(line);
    if (match) {
      if (current.level || current.lines.some((s) => s.trim())) blocks.push(current);
      current = { title: match[2].trim(), level: match[1].length, lines: [] };
    } else current.lines.push(line);
  }
  if (current.level || current.lines.some((s) => s.trim())) blocks.push(current);
  if (!blocks.length) return [];
  const hasHeadings = blocks.some((block) => block.level > 0);
  let part: string | null = null;
  const chapters: StructuredChapter[] = [];
  blocks.forEach((block, i) => {
    const content = block.lines.join('\n').trim();
    if (block.level === 0) {
      chapters.push({ title: hasHeadings ? 'Front matter' : bookTitle || 'Text', content, level: 0, part_title: null });
      return;
    }
    if (block.level === 2) {
      const structural = !content && blocks[i + 1]?.level === 3;
      part = structural || /^(part|book|volume)\b|\((?:part|book|volume)\s+(?:[ivxlcdm]+|\d+)\)\s*$/i.test(block.title) ? block.title : null;
      if (structural) return;
    }
    chapters.push({ title: block.title, content, level: block.level, part_title: block.level === 3 ? part : null });
  });
  return chapters;
}

/**
 * The name a reader sees. "Front matter" is our own name for the text before a book's first heading (heading level 0);
 * it is shown as the book's title. Display only: tracks and saved places compare the stored name. A real heading keeps
 * its words, and so does a chapter without a level (a document the host built itself).
 */
export function shownTitle(chapter: { title: string; headingLevel?: number }, bookTitle: string): string {
  return chapter.headingLevel === 0 && chapter.title === 'Front matter' && bookTitle ? bookTitle : chapter.title;
}
