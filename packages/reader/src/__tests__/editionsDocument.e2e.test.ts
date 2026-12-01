import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { ENGINE_SOURCE, parallelDocument, type BookDocument } from '@libraryofages/kit-core';
import { buildReaderDocument } from '../document';
import { renderChapterHtml } from '../markdown';
import { DEFAULT_SETTINGS } from '../useReaderSettings';
import { ecSummaryDocument, ecTextDocument } from '../../../kit-core/fixtures/editions/ec-adapter';

/**
 * Builds the real page documents for the editions journey `e2e/editions.spec.mjs` (one-app G3c 3c.1): Brenton Genesis 5,
 * the summarized version (one chapter, a section per Genesis chapter), and Brenton beside the KJV for Genesis 5.
 * With EDITIONS_E2E_OUT=<dir> they are written there as brenton-5.html, summary.html, parallel-5.html (+ theme.json).
 */
const theme = { name: 'light', colors: { background: '#fbf7ef', text: '#2a2118', muted: '#7a6a58', accent: '#8a5a1c', surface: '#f1e9da', border: '#d9ccb6', ornament: '#a0692a' }, fonts: { serif: 'Georgia, serif', sans: 'system-ui, sans-serif' } };
const page = (doc: BookDocument, i: number) => buildReaderDocument({ bodyHtml: renderChapterHtml(doc.chapters[i].markdown), theme, settings: DEFAULT_SETTINGS, engineSource: ENGINE_SOURCE });

test('the editions page documents carry the anchors the switch lands on, and the parallel role', () => {
  const brenton = ecTextDocument('v1-brenton', [1, 2, 3, 4, 5], 'ec:v1-brenton');
  const kjv = ecTextDocument('v1-kjv', [1, 2, 3, 4, 5], 'ec:v1-kjv');
  const docs = { 'brenton-5.html': page(brenton, 4), 'summary.html': page(ecSummaryDocument('ec:900001'), 0), 'parallel-5.html': page(parallelDocument(brenton, kjv), 4) };
  expect(docs['brenton-5.html']).toContain('data-anchor="5:12"');
  expect(docs['summary.html']).toContain('data-anchor="5"');
  expect(docs['parallel-5.html'].match(/data-role="parallel"/g)!.length).toBeGreaterThan(30);
  const out = process.env.EDITIONS_E2E_OUT;
  if (out) {
    mkdirSync(out, { recursive: true });
    for (const [name, html] of Object.entries(docs)) writeFileSync(join(out, name), html);
    writeFileSync(join(out, 'theme.json'), JSON.stringify(theme));
  }
});
