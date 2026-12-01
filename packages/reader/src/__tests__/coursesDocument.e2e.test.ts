import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { ENGINE_SOURCE, courseBookDocument, type BookDocument } from '@libraryofages/kit-core';
import { buildReaderDocument } from '../document';
import { chapterBlockPaths, renderChapterHtml } from '../markdown';
import { DEFAULT_SETTINGS } from '../useReaderSettings';
import { DEFAULT_LABELS } from '../labels';
import { aqCourse, aqLesson, ecCourse, ecLesson, fixture, type AqLesson, type EcLesson, type EcLessonAudio } from '../../../kit-core/fixtures/courses/adapter';

/**
 * Builds the real lesson page documents for the courses journey `e2e/courses.spec.mjs` (one-app G3d 3d.1): EC Foundation
 * lesson 1, Learn Aquinas Angels lesson 1 and the locked lesson 2. With COURSES_E2E_OUT=<dir> they are written there as
 * ec-foundation-1.html, aq-angels-1.html, aq-angels-2.html, with paths.json (each page's top-level block paths) and theme.json.
 */
const theme = { name: 'light', colors: { background: '#fbf7ef', text: '#2a2118', muted: '#7a6a58', accent: '#8a5a1c', surface: '#f1e9da', border: '#d9ccb6', ornament: '#a0692a' }, fonts: { serif: 'Georgia, serif', sans: 'system-ui, sans-serif' } };
const page = (doc: BookDocument, i: number) => buildReaderDocument({ bodyHtml: renderChapterHtml(doc.chapters[i].markdown), theme, settings: DEFAULT_SETTINGS, engineSource: ENGINE_SOURCE, revealLabel: DEFAULT_LABELS.showAnswer });

test('the lesson page documents carry the Q&A roles at their paths', () => {
  const ec = courseBookDocument(ecCourse('foundation', 'Foundation', [ecLesson(fixture('courses/ec-foundation-l1.json') as EcLesson, fixture('courses/ec-foundation-l1-audio.json') as EcLessonAudio)], 'course-foundation'));
  const aq = courseBookDocument(aqCourse('course-aquinas-angels', 'Angels', [aqLesson(fixture('courses/aq-angels-l1.json') as AqLesson), aqLesson(fixture('courses/aq-angels-l2.json') as AqLesson)], { state: 'preview' }));
  const docs = { 'ec-foundation-1.html': page(ec, 0), 'aq-angels-1.html': page(aq, 0), 'aq-angels-2.html': page(aq, 1) };
  const paths = { 'ec-foundation-1.html': chapterBlockPaths(ec.chapters[0].markdown), 'aq-angels-1.html': chapterBlockPaths(aq.chapters[0].markdown), 'aq-angels-2.html': chapterBlockPaths(aq.chapters[1].markdown) };
  expect(docs['ec-foundation-1.html']).toContain('data-role="answer" data-path="L1.23"');
  expect(docs['aq-angels-1.html']).toContain('data-role="answer" data-path="L1.q2.a1"');
  expect(docs['aq-angels-2.html']).toContain('data-hold="L2.rest"');
  const out = process.env.COURSES_E2E_OUT;
  if (out) {
    mkdirSync(out, { recursive: true });
    for (const [name, html] of Object.entries(docs)) writeFileSync(join(out, name), html);
    writeFileSync(join(out, 'paths.json'), JSON.stringify(paths));
    writeFileSync(join(out, 'theme.json'), JSON.stringify(theme));
  }
});
