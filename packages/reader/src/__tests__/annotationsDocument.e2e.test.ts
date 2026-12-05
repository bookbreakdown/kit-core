import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { ENGINE_SOURCE, chapterFromBlocks, chapterMarks, placeAnnotations, type BookDocument } from '@libraryofages/kit-core';
import { buildReaderDocument, themeVariables } from '../document';
import { renderChapterHtml } from '../markdown';
import { DEFAULT_SETTINGS } from '../useReaderSettings';
import { ecAnnotation, ecLock, type EcNote, type EcOffer } from '../../../kit-core/fixtures/annotations/ec-adapter';

/**
 * Builds the real page documents for the Chromium journey `e2e/annotations.spec.mjs` (one-app G3b): EC Genesis 1 with the
 * marks the reader sends for its 2 real notes, and a lesson page with every block role and a hold. With
 * ANNOTATIONS_E2E_OUT=<dir> they are written there (genesis1.html + .json, roles.html + .json).
 */
const FIX = join(__dirname, '../../../kit-core/fixtures');
const json = (rel: string) => JSON.parse(readFileSync(join(FIX, rel), 'utf8'));
const ec = json('timing/ec-v1-brenton-ch1-chapter.json').data as { chapter_label: string; verses: Array<{ anchor: string; display_number: string; text: string }> };
const notes = json('annotations/ec-v1-brenton-ch1-annotations.json').data.annotations as EcNote[];
const offer = json('annotations/ec-offer-ec-unlock.json').offer as EcOffer;
const REV = 'ec:v1-brenton';
export const theme = { name: 'light', colors: { background: '#fbf7ef', text: '#2a2118', muted: '#7a6a58', accent: '#8a5a1c', surface: '#f1e9da', border: '#d9ccb6', ornament: '#a0692a', highlight: '#f3dca4' }, fonts: { serif: 'Georgia, serif', sans: 'system-ui, sans-serif' } };
const genesis: BookDocument = { title: 'Genesis', finishChapterIndex: null, revisionId: REV, chapters: [
  chapterFromBlocks(0, ec.chapter_label, [{ markdown: `### ${ec.chapter_label}`, path: '1' }, ...ec.verses.map((v) => ({ markdown: v.text, path: v.anchor, verse: v.display_number }))]),
] };
const lesson = chapterFromBlocks(0, 'Lesson 4', [
  { markdown: '### Lesson 4: The beginning', path: 'L4' },
  { markdown: 'In the beginning God made the heaven and the earth.', path: 'L4.1', role: 'scripture' },
  { markdown: 'Lord, open my lips, and my mouth shall declare your praise.', path: 'L4.2', role: 'prayer' },
  { markdown: 'What does it mean that the world has a beginning? Sit with the question before reading on.', path: 'L4.3', role: 'reflection' },
  { markdown: 'The beginning is the most important part of the work.', path: 'L4.4', role: 'quote' },
  { markdown: 'Verses 5 to 9 are not in this edition. They survive only in the Ge’ez text; the summary edition retells them.', hold: { from: '1:5', to: '1:9' } },
  { markdown: 'A plain paragraph closes the lesson, styled as the body text.', path: 'L4.5' },
]);

test('the Genesis 1 page document and the lesson page document carry what the journey checks', () => {
  const free = placeAnnotations(genesis, notes.map((n) => ecAnnotation(n, REV, null)));
  const locked = placeAnnotations(genesis, [ecAnnotation(notes[0], REV, null), ecAnnotation(ecLock(notes[1]), REV, offer)]);
  expect(free.dropped).toEqual([]);
  const html = buildReaderDocument({ bodyHtml: renderChapterHtml(genesis.chapters[0].markdown), theme, settings: DEFAULT_SETTINGS, engineSource: ENGINE_SOURCE });
  expect(html).toContain("case 'marks': applyMarks(cmd.marks); break;");
  const roles = buildReaderDocument({ bodyHtml: renderChapterHtml(lesson.markdown), theme, settings: DEFAULT_SETTINGS, engineSource: ENGINE_SOURCE });
  expect(renderChapterHtml(lesson.markdown).match(/data-role="/g)).toHaveLength(4);
  const out = process.env.ANNOTATIONS_E2E_OUT;
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'genesis1.html'), html);
    writeFileSync(join(out, 'genesis1.html.json'), JSON.stringify({
      marks: chapterMarks(free, 0), lockedMarks: chapterMarks(locked, 0), quotes: Object.fromEntries(notes.map((n) => [String(n.id), n.anchor.quote])),
      blockOf27: genesis.chapters[0].blocks!.findIndex((b) => b.path === '1:27'),
    }));
    writeFileSync(join(out, 'roles.html'), roles);
    writeFileSync(join(out, 'roles.html.json'), JSON.stringify({ theme: theme.colors, dimmed: themeVariables(theme, { ...DEFAULT_SETTINGS, brightness: 0.5 }) }));
  }
  expect(dirname(out ?? '/x')).toBeTruthy();
});
