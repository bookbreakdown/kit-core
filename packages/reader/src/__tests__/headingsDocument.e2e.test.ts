import { mkdirSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { ENGINE_SOURCE, chapterFromBlocks } from '@libraryofages/kit-core';
import { buildReaderDocument } from '../document';
import { renderChapterHtml } from '../markdown';
import { DEFAULT_SETTINGS } from '../useReaderSettings';

/** The phones' page document for `e2e/headings.spec.mjs` (written with HEADING_E2E_OUT=<file.html>): a lesson with headings. */
const theme = { name: 'light', colors: { background: '#fff', text: '#000', muted: '#777', accent: '#875', surface: '#eee', border: '#ccc' }, fonts: { serif: 'serif', sans: 'sans-serif' } };
const line = 'An Ethiopian Bible can look familiar when you open it, and yet hold more than you expect to find there. ';

test('a lesson document with twelve headings', () => {
  const blocks = Array.from({ length: 12 }, (_, i) => [{ markdown: `### Part ${i + 1}`, path: `h${i}` }, { markdown: line.repeat(2 + (i % 4)), path: `p${i}` }]).flat();
  const chapter = chapterFromBlocks(0, 'Lesson', blocks);
  const html = buildReaderDocument({ bodyHtml: renderChapterHtml(chapter.markdown), theme, settings: DEFAULT_SETTINGS, engineSource: ENGINE_SOURCE, keepHeadings: true });
  expect(html.match(/<h3/g)).toHaveLength(12);
  const out = process.env.HEADING_E2E_OUT;
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, html); }
});
